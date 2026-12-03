/**
 * An MCP server, so an AI tool (Claude, Cursor, anything that speaks MCP)
 * can ask your Sigwald what to do next and keep it current: add what you
 * ask it to, finish what you've done, drop what you've let go of, and send
 * work to the Inbox. It reaches only what its token's scopes allow.
 *
 * The tools are told to act only on what you say: the point is help that
 * doesn't invade.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { type Sigwald, SigwaldError, type Task } from "./client.ts";

export const VERSION = "0.1.0";

type Result = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

function line(task: Task): string {
  const bits = [task.title];
  if (task.due) bits.push(`due ${task.due}`);
  if (task.source) bits.push(`from ${task.source}`);
  if (task.minutes) bits.push(`~${task.minutes} min`);
  return `${bits.join(" · ")}  [id ${task.id}]${task.url ? `\n  ${task.url}` : ""}`;
}

const say = (text: string): Result => ({
  content: [{ type: "text", text }],
});

/** Sigwald's refusal, in words the person can act on. */
function refused(error: unknown): Result {
  if (error instanceof SigwaldError) {
    const hint =
      error.code === "missing_scope" && error.scope
        ? ` This token wasn't given ${error.scope}: make one that has it in Sigwald, Settings, API tokens.`
        : error.code === "token_revoked" || error.code === "token_expired"
          ? " Make a new token in Sigwald, Settings, API tokens."
          : "";
    return { ...say(`${error.message}${hint}`), isError: true };
  }
  return {
    ...say(error instanceof Error ? error.message : String(error)),
    isError: true,
  };
}

async function attempt(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    return refused(error);
  }
}

const inboxItem = z.object({
  title: z.string().min(1).max(300),
  id: z
    .string()
    .regex(/^[A-Za-z0-9:._-]{1,200}$/)
    .optional()
    .describe("Your own id for it: send it again to update it."),
  due: z
    .string()
    .optional()
    .describe("A day (2026-12-05) or a time with its offset."),
  start: z
    .string()
    .optional()
    .describe("A time with its offset: it goes on the calendar instead."),
  end: z.string().optional(),
  busy: z
    .boolean()
    .optional()
    .describe(
      "For a time: false keeps it off the scheduler (it blocks by default)."
    ),
  url: z.string().url().optional(),
  note: z.string().max(8000).optional(),
  minutes: z.number().int().min(1).max(1440).optional(),
  priority: z.enum(["urgent", "high", "medium", "low"]).optional(),
  list: z.string().max(60).optional(),
  done: z
    .boolean()
    .optional()
    .describe("true finishes what was sent with this id."),
});

/** The server and its tools, over a client you made. */
export function serve(sigwald: Sigwald): McpServer {
  const server = new McpServer({ name: "sigwald", version: VERSION });

  server.registerTool(
    "next_task",
    {
      title: "What to do next",
      description:
        "The one task Sigwald would put first for the person right now, then the next few. Use it when they ask what to do next or what's on their plate. Lead with the first task alone; mention the rest only if they ask.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      attempt(async () => {
        const next = await sigwald.next();
        if (!next.top) return say("Nothing is open. A clear plate.");
        const then = next.then.slice(0, 4);
        return say(
          [
            `Next: ${line(next.top)}`,
            ...(then.length
              ? ["", "After that:", ...then.map((t) => `- ${line(t)}`)]
              : []),
          ].join("\n")
        );
      })
  );

  server.registerTool(
    "find_tasks",
    {
      title: "Find tasks",
      description:
        "The person's open tasks, or those whose title contains `search`. Use it to find a task's id before finishing or dropping it.",
      inputSchema: {
        search: z.string().max(200).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ search }) =>
      attempt(async () => {
        const tasks = await sigwald.tasks(search);
        if (tasks.length === 0) {
          return say(
            search ? `No open task has "${search}".` : "Nothing is open."
          );
        }
        const shown = tasks.slice(0, 25);
        return say(
          [
            ...shown.map((t) => `- ${line(t)}`),
            ...(tasks.length > shown.length
              ? [`(${tasks.length - shown.length} more; search to narrow it)`]
              : []),
          ].join("\n")
        );
      })
  );

  server.registerTool(
    "add_task",
    {
      title: "Add a task",
      description:
        "Adds a task the person asked you to add, in their words. Don't add tasks they didn't ask for.",
      inputSchema: {
        title: z.string().min(1).max(300),
        due: z
          .string()
          .optional()
          .describe("A day (2026-12-05) or a time with its offset."),
        minutes: z.number().int().min(1).max(1440).optional(),
        priority: z.enum(["high", "medium", "low"]).optional(),
        note: z.string().max(8000).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    (task) =>
      attempt(async () => say(`Added: ${line(await sigwald.add(task))}`))
  );

  server.registerTool(
    "complete_task",
    {
      title: "Mark a task done",
      description:
        "Marks a task done, by its id (find_tasks gives it). Only when the person says they finished it.",
      inputSchema: { id: z.string().min(1) },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id }) =>
      attempt(async () => {
        await sigwald.done(id);
        return say("Done.");
      })
  );

  server.registerTool(
    "drop_task",
    {
      title: "Drop a task",
      description:
        "Drops a task, by its id: it leaves the person's lists without counting as done, and they can put it back in Sigwald. Only when they say to drop or let go of it; ask them first if it isn't clear.",
      inputSchema: { id: z.string().min(1) },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id }) =>
      attempt(async () => {
        await sigwald.drop(id);
        return say("Dropped. It can be put back in Sigwald.");
      })
  );

  server.registerTool(
    "send_to_inbox",
    {
      title: "Send work to the Inbox",
      description:
        "Sends tasks or calendar events into Sigwald's Inbox, up to 50 at a time: for work that lives somewhere Sigwald doesn't read. Give each an id to update or finish it later. revision, a number that only grows, keeps a late batch from undoing a newer one.",
      inputSchema: {
        items: z.array(inboxItem).min(1).max(50),
        revision: z.number().int().min(0).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    ({ items, revision }) =>
      attempt(async () => {
        const sent = await sigwald.send(items, revision);
        return say(
          sent.duplicate
            ? `Already taken (revision ${sent.revision}).`
            : `Sent ${sent.received}: ${sent.created ?? 0} new, ${sent.finished ?? 0} finished.`
        );
      })
  );

  return server;
}

/** Serves over stdin and stdout, as an AI tool starts it. */
export async function runMcp(sigwald: Sigwald): Promise<void> {
  await serve(sigwald).connect(new StdioServerTransport());
}
