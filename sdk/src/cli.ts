#!/usr/bin/env node

/**
 * sigwald: your Sigwald from a terminal, and the MCP server for AI tools.
 *
 *   sigwald next                       the one task to do now
 *   sigwald tasks [search]             open tasks, with their ids
 *   sigwald add "Title" [--due 2026-12-05] [--minutes 30] [--priority high] [--note "…"]
 *   sigwald done <id>
 *   sigwald drop <id>
 *   sigwald inbox <file.json | ->      send { "items": [...] } to the Inbox
 *   sigwald mcp                        serve MCP over stdio
 *
 * It reads SIGWALD_URL and SIGWALD_TOKEN (an API token from Settings, API
 * tokens). --json prints what Sigwald answered, for scripts.
 */
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  type InboxItem,
  type NewTask,
  type Sigwald,
  SigwaldError,
  type Task,
  fromEnv,
} from "./client.ts";
import { VERSION, runMcp } from "./mcp.ts";

export const USAGE = `sigwald ${VERSION}: your Sigwald from a terminal, and an MCP server for AI tools

  sigwald next                      the one task to do now
  sigwald tasks [search]            open tasks, with their ids
  sigwald add "Title" [--due 2026-12-05] [--minutes 30] [--priority high|medium|low] [--note "..."]
  sigwald done <id>                 mark it done
  sigwald drop <id>                 drop it (Sigwald can put it back)
  sigwald inbox <file.json | ->     send { "items": [...] } to the Inbox
  sigwald mcp                       serve MCP over stdio, for an AI tool

Set SIGWALD_URL to your Sigwald's address and SIGWALD_TOKEN to an API token
(Settings, API tokens). Add --json for what Sigwald answered.`;

export interface Parsed {
  command: string;
  args: string[];
  flags: Record<string, string>;
  json: boolean;
}

const VALUED = new Set(["due", "minutes", "priority", "note"]);

/** Splits argv into a command, its words and its --flags. */
export function parse(argv: string[]): Parsed {
  const [command = "help", ...rest] = argv;
  const args: string[] = [];
  const flags: Record<string, string> = {};
  let json = false;
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (word === "--json") {
      json = true;
    } else if (word.startsWith("--")) {
      const flag = word.slice(2);
      const eq = flag.indexOf("=");
      const name = eq < 0 ? flag : flag.slice(0, eq);
      const inline = eq < 0 ? undefined : flag.slice(eq + 1);
      if (!VALUED.has(name)) throw new Error(`Unknown option --${name}`);
      const value = inline ?? rest[++i];
      if (value === undefined) throw new Error(`--${name} needs a value`);
      flags[name] = value;
    } else {
      args.push(word);
    }
  }
  return { command, args, flags, json };
}

/** A new task from `add`'s words and flags. */
export function newTask(parsed: Parsed): NewTask {
  const title = parsed.args.join(" ").trim();
  if (!title) throw new Error('Name it: sigwald add "Send Mara the deck"');
  const task: NewTask = { title };
  if (parsed.flags.due) task.due = parsed.flags.due;
  if (parsed.flags.note) task.note = parsed.flags.note;
  if (parsed.flags.minutes) {
    const minutes = Number(parsed.flags.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      throw new Error("--minutes takes a whole number from 1 to 1440");
    }
    task.minutes = minutes;
  }
  if (parsed.flags.priority) {
    const p = parsed.flags.priority;
    if (p !== "high" && p !== "medium" && p !== "low") {
      throw new Error("--priority takes high, medium or low");
    }
    task.priority = p;
  }
  return task;
}

function show(task: Task): string {
  const bits = [task.title];
  if (task.due) bits.push(`due ${new Date(task.due).toLocaleString()}`);
  if (task.source) bits.push(task.source.toLowerCase());
  return `${bits.join("  ·  ")}\n  ${task.id}${task.url ? `  ${task.url}` : ""}`;
}

function readItems(from: string): { items: InboxItem[]; revision?: number } {
  const raw = readFileSync(from === "-" ? 0 : from, "utf8");
  const body = JSON.parse(raw) as unknown;
  if (Array.isArray(body)) return { items: body as InboxItem[] };
  if (
    body &&
    typeof body === "object" &&
    Array.isArray((body as { items?: unknown }).items)
  ) {
    return body as { items: InboxItem[]; revision?: number };
  }
  return { items: [body as InboxItem] };
}

/** Runs one command; what it prints goes to `out`. */
export async function run(
  parsed: Parsed,
  sigwald: Sigwald,
  out: (text: string) => void
): Promise<void> {
  const print = (human: string, raw: unknown) =>
    out(parsed.json ? JSON.stringify(raw, null, 2) : human);

  switch (parsed.command) {
    case "next": {
      const next = await sigwald.next();
      print(
        next.top ? show(next.top) : "Nothing is open. A clear plate.",
        next
      );
      return;
    }
    case "tasks": {
      const tasks = await sigwald.tasks(parsed.args.join(" ") || undefined);
      print(
        tasks.length ? tasks.map(show).join("\n") : "Nothing is open.",
        tasks
      );
      return;
    }
    case "add": {
      const task = await sigwald.add(newTask(parsed));
      print(`Added: ${show(task)}`, task);
      return;
    }
    case "done":
    case "drop": {
      const id = parsed.args[0];
      if (!id)
        throw new Error(
          `Which one? sigwald ${parsed.command} <id> (sigwald tasks shows ids)`
        );
      if (parsed.command === "done") await sigwald.done(id);
      else await sigwald.drop(id);
      print(
        parsed.command === "done"
          ? "Done."
          : "Dropped. It can be put back in Sigwald.",
        { ok: true }
      );
      return;
    }
    case "inbox": {
      const from = parsed.args[0];
      if (!from)
        throw new Error("sigwald inbox <file.json>, or - to read stdin");
      const { items, revision } = readItems(from);
      const sent = await sigwald.send(items, revision);
      print(
        sent.duplicate
          ? `Already taken (revision ${sent.revision}).`
          : `Sent ${sent.received}: ${sent.created ?? 0} new, ${sent.finished ?? 0} finished.`,
        sent
      );
      return;
    }
    default:
      throw new Error(`Unknown command ${parsed.command}\n\n${USAGE}`);
  }
}

async function main(argv: string[]): Promise<number> {
  let parsed: Parsed;
  try {
    parsed = parse(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (["help", "--help", "-h"].includes(parsed.command)) {
    console.log(USAGE);
    return 0;
  }
  if (["version", "--version", "-v"].includes(parsed.command)) {
    console.log(VERSION);
    return 0;
  }
  try {
    const sigwald = fromEnv();
    if (parsed.command === "mcp") {
      await runMcp(sigwald);
      return -1; // keeps serving until the tool closes stdin
    }
    await run(parsed, sigwald, (text) => console.log(text));
    return 0;
  } catch (error) {
    if (
      error instanceof SigwaldError &&
      error.code === "missing_scope" &&
      error.scope
    ) {
      console.error(
        `${error.message} Make a token with ${error.scope} in Sigwald, Settings, API tokens.`
      );
    } else {
      console.error(error instanceof Error ? error.message : String(error));
    }
    return 1;
  }
}

// Run only when started as the command (npm's bin link included), not when imported.
const invoked = process.argv[1]
  ? pathToFileURL(realpathSync(process.argv[1])).href
  : "";
if (invoked === import.meta.url) {
  main(process.argv.slice(2)).then((code) => {
    if (code >= 0) process.exitCode = code;
  });
}
