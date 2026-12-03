/**
 * A client for your Sigwald's API, and the only place this package talks to
 * the network: every call goes through `request`, to the one Sigwald you
 * point it at, with the API token you made for it (Settings, API tokens).
 *
 * It does what a token can reach and nothing else: the next task, finding
 * tasks, adding one, finishing or dropping one, and sending work to the
 * Inbox. Which of these a token may do is up to the scopes you gave it.
 */

export interface SigwaldOptions {
  /** Where your Sigwald is, like https://sigwald.example.com. */
  url: string;
  /** An API token, sgw_… */
  token: string;
  /** For tests, or a runtime with its own fetch. */
  fetch?: typeof fetch;
}

/** A task as this package hands it back: what you need to act on it. */
export interface Task {
  id: string;
  title: string;
  /** When it's due (ISO), if it is. */
  due: string | null;
  /** Where it came from: a module (GITHUB, CANVAS, INBOX) or you (null). */
  source: string | null;
  /** A link back to it where it lives, if it has one. */
  url: string | null;
  /** How long it takes, in minutes, if known. */
  minutes: number | null;
  status: string;
}

export interface Next {
  /** The one task Focus would show you now, or null when nothing is open. */
  top: Task | null;
  /** The rest, in the order Focus would show them. */
  then: Task[];
}

export interface NewTask {
  title: string;
  /** A day (2026-12-05) or a time with its offset. */
  due?: string;
  minutes?: number;
  priority?: "high" | "medium" | "low";
  note?: string;
}

/** What the Inbox takes: see Modules, Inbox, in your Sigwald. */
export interface InboxItem {
  title: string;
  id?: string;
  due?: string;
  start?: string;
  end?: string;
  busy?: boolean;
  url?: string;
  note?: string;
  minutes?: number;
  priority?: "urgent" | "high" | "medium" | "low";
  list?: string;
  done?: boolean;
}

export interface Sent {
  received: number;
  created?: number;
  finished?: number;
  duplicate?: boolean;
  revision?: number;
}

/** What Sigwald said when it refused, in its own words. */
export class SigwaldError extends Error {
  readonly status: number;
  /** Sigwald's reason: missing_scope, token_revoked, stale_revision, … */
  readonly code: string | null;
  /** The scope the token was missing, for missing_scope. */
  readonly scope: string | null;

  constructor(
    message: string,
    status: number,
    code: string | null = null,
    scope: string | null = null
  ) {
    super(message);
    this.name = "SigwaldError";
    this.status = status;
    this.code = code;
    this.scope = scope;
  }
}

const TOKEN = /^sgw_[0-9A-Za-z]{43}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIMEOUT_MS = 20_000;

/**
 * Checks where it may send the token: https, or plain http only to this
 * machine, so a token never crosses a network unencrypted.
 */
function baseOf(url: string): URL {
  let base: URL;
  try {
    base = new URL(url);
  } catch {
    throw new SigwaldError(`${url} isn't an address`, 0, "bad_url");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && local)) {
    throw new SigwaldError(
      "Sigwald's address has to start with https:// (plain http only for localhost)",
      0,
      "bad_url"
    );
  }
  return base;
}

/** A day becomes the end of that day where you are, as Sigwald's own form does. */
export function dueOf(due: string): string {
  if (!DAY.test(due)) {
    const at = new Date(due);
    if (Number.isNaN(at.getTime()) || !/[zZ]|[+-]\d{2}:\d{2}$/.test(due)) {
      throw new SigwaldError(
        `due must be a day (2026-12-05) or a time with its offset, not ${due}`,
        0,
        "bad_due"
      );
    }
    return at.toISOString();
  }
  const [y, m, d] = due.split("-").map(Number);
  const at = new Date(y, m - 1, d, 23, 59, 0, 0);
  if (at.getMonth() !== m - 1) {
    throw new SigwaldError(`${due} isn't a real day`, 0, "bad_due");
  }
  return at.toISOString();
}

type Row = Record<string, unknown>;

const text = (v: unknown): string | null =>
  typeof v === "string" && v ? v : null;

export function taskOf(row: Row): Task {
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    // The queue's own due (sigwald.dueAt) is the one Focus acts on: a day
    // without a time runs to its end, and a task kept for this week is due
    // when it was kept for.
    due: text((row.sigwald as Row | undefined)?.dueAt) ?? text(row.dueDate),
    source: text(row.source),
    url: text(row.externalUrl),
    minutes: typeof row.duration === "number" ? row.duration : null,
    status: String(row.status ?? "todo"),
  };
}

export function connect(options: SigwaldOptions) {
  const base = baseOf(options.url);
  if (!TOKEN.test(options.token)) {
    throw new SigwaldError(
      "That isn't an API token (sgw_…). Make one in Sigwald: Settings, API tokens.",
      0,
      "bad_token"
    );
  }
  const send = options.fetch ?? fetch;

  async function request(
    method: string,
    path: string,
    body?: unknown
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await send(new URL(path, base), {
        method,
        headers: {
          Authorization: `Bearer ${options.token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new SigwaldError(
        `Couldn't reach Sigwald at ${base.origin}: ${error instanceof Error ? error.message : String(error)}`,
        0,
        "unreachable"
      );
    }
    const raw = await response.text();
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const said = (parsed ?? {}) as Row;
      throw new SigwaldError(
        text(said.message) ??
          text(said.error) ??
          (raw.slice(0, 200) || `Sigwald answered ${response.status}`),
        response.status,
        text(said.error),
        text(said.scope)
      );
    }
    return parsed;
  }

  const interact = (taskId: string, action: "COMPLETED" | "DROPPED") =>
    request("POST", "/api/sigwald/focus/interact", {
      taskId,
      action,
      sessionId: crypto.randomUUID(),
    });

  return {
    /** The next task, as Focus would show it (tasks:read). */
    async next(): Promise<Next> {
      const body = (await request("GET", "/api/sigwald/focus/queue")) as {
        ranked?: Row[];
      };
      const ranked = (body?.ranked ?? []).map(taskOf);
      return { top: ranked[0] ?? null, then: ranked.slice(1) };
    },

    /**
     * Every open task, as Today lists it, optionally only those whose title
     * has `search` (tasks:read). Closed and dropped work isn't in it.
     */
    async tasks(search?: string): Promise<Task[]> {
      const body = (await request("GET", "/api/sigwald/focus/queue")) as {
        inventory?: Row[];
      };
      const needle = search?.trim().toLowerCase();
      return (body?.inventory ?? [])
        .filter((r) => !r.droppedAt && !r.closedAt)
        .map(taskOf)
        .filter((t) => !needle || t.title.toLowerCase().includes(needle));
    },

    /** Adds a task of your own (tasks:write). */
    async add(task: NewTask): Promise<Task> {
      const title = task.title?.trim();
      if (!title) throw new SigwaldError("A task needs a title", 0, "bad_task");
      const row = (await request("POST", "/api/tasks", {
        title,
        status: "todo",
        ...(task.due ? { dueDate: dueOf(task.due) } : {}),
        ...(task.minutes ? { duration: Math.round(task.minutes) } : {}),
        ...(task.priority ? { priority: task.priority } : {}),
        ...(task.note ? { description: task.note } : {}),
      })) as Row;
      return taskOf(row);
    },

    /** Marks a task done, as finishing it in Focus does (tasks:write). */
    async done(taskId: string): Promise<void> {
      await interact(taskId, "COMPLETED");
    },

    /** Drops a task: it leaves your lists, and Sigwald can put it back (tasks:write). */
    async drop(taskId: string): Promise<void> {
      await interact(taskId, "DROPPED");
    },

    /**
     * Sends work to the Inbox (inbox:write). With a revision, a number that
     * only grows, a batch that arrives late is refused instead of undoing a
     * newer one.
     */
    async send(items: InboxItem[], revision?: number): Promise<Sent> {
      return (await request("POST", "/api/sigwald/inbox/items", {
        items,
        ...(revision === undefined ? {} : { revision }),
      })) as Sent;
    },
  };
}

export type Sigwald = ReturnType<typeof connect>;

/** A client from SIGWALD_URL and SIGWALD_TOKEN. */
export function fromEnv(env: NodeJS.ProcessEnv = process.env): Sigwald {
  const url = env.SIGWALD_URL;
  const token = env.SIGWALD_TOKEN;
  if (!url || !token) {
    throw new SigwaldError(
      "Set SIGWALD_URL (your Sigwald's address) and SIGWALD_TOKEN (an API token from Settings, API tokens).",
      0,
      "not_configured"
    );
  }
  return connect({ url, token });
}
