/**
 * The one way a reminder leaves Sigwald (the Reminders module,
 * src/modules/reminders). Nothing else posts to ntfy or Discord, so what
 * leaves is auditable here and in DATAFLOW.md.
 *
 * - ntfy: an https topic URL the person chose, on a public host (checked
 *   before every send, DNS included), with an optional access token.
 * - Discord: an https webhook URL on discord.com, with mentions turned off.
 *
 * Each send is one POST of a title, a line of text and a link back to
 * Focus, with no redirects followed and a 10-second limit.
 * `SIGWALD_REMINDERS=off` refuses every send.
 */
import { assertPublicHost, assertResolvesPublic } from "@/lib/net/public-host";

export type ReminderChannel = "ntfy" | "discord";

export const REMINDER_CHANNELS: readonly ReminderChannel[] = [
  "ntfy",
  "discord",
];

export interface ReminderMessage {
  title: string;
  body: string;
  /** Where tapping it goes: Focus, or the task. */
  url: string;
}

export interface ReminderTarget {
  channel: ReminderChannel;
  /** The ntfy topic URL or the Discord webhook URL. */
  target: string;
  /** An ntfy access token, for a protected topic. */
  token?: string | null;
}

/**
 * How a send ended. `unsure` is a send that may have arrived (it timed out
 * after leaving): it mustn't be retried, or the person gets it twice.
 */
export type SendResult =
  | { ok: true }
  | { ok: false; unsure: boolean; error: string };

const TIMEOUT_MS = 10_000;
const DISCORD_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "ptb.discord.com",
  "canary.discord.com",
]);
/** Discord refuses content over 2,000 characters. */
const DISCORD_MAX = 2000;

/**
 * Why a target can't be used, in plain words, or null when it's fine. Checks
 * the address only; `sendReminder` also checks where an ntfy host resolves.
 */
export function targetProblem(
  channel: ReminderChannel,
  target: string
): string | null {
  let url: URL;
  try {
    url = new URL(target.trim());
  } catch {
    return "That isn't a web address.";
  }
  if (url.protocol !== "https:") return "It has to start with https://.";
  if (url.username || url.password) {
    return "Leave the name and password out of the address.";
  }
  if (channel === "discord") {
    if (!DISCORD_HOSTS.has(url.hostname)) {
      return "A Discord webhook address starts with https://discord.com/api/webhooks/.";
    }
    if (!/^\/api\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname)) {
      return "That isn't a Discord webhook address.";
    }
    return null;
  }
  if (url.pathname.replace(/\//g, "") === "") {
    return "Add the topic to the address, like https://ntfy.sh/your-topic.";
  }
  try {
    assertPublicHost(url);
  } catch {
    return "The address has to be on the public internet.";
  }
  return null;
}

/** "ntfy.sh/•••" or "discord.com/•••": enough to recognise it, never the secret part. */
export function targetHint(target: string): string {
  try {
    return `${new URL(target).hostname}/•••`;
  } catch {
    return "•••";
  }
}

function request(
  to: ReminderTarget,
  message: ReminderMessage
): { url: string; init: RequestInit } {
  if (to.channel === "discord") {
    const content = `**${message.title}**\n${message.body}\n${message.url}`;
    return {
      url: to.target.trim(),
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: content.slice(0, DISCORD_MAX),
          // A reminder never pings anyone, whatever its text says.
          allowed_mentions: { parse: [] },
        }),
      },
    };
  }
  // ntfy reads headers as Latin-1: a title outside it goes in the body.
  const latin1 = /^[\x20-\x7e\xa0-\xff]*$/.test(message.title);
  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    Click: message.url,
  };
  if (latin1) headers.Title = message.title;
  if (to.token) headers.Authorization = `Bearer ${to.token}`;
  return {
    url: to.target.trim(),
    init: {
      method: "POST",
      headers,
      body: latin1 ? message.body : `${message.title}\n${message.body}`,
    },
  };
}

/** Errors that happen before a request is sent: nothing can have arrived. */
const BEFORE_SENDING = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

function neverLeft(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === "string" && BEFORE_SENDING.has(cause.code);
}

/** Sends one reminder. Never throws: a failure comes back in plain words. */
export async function sendReminder(
  to: ReminderTarget,
  message: ReminderMessage,
  fetchImpl: typeof fetch = fetch
): Promise<SendResult> {
  if (process.env.SIGWALD_REMINDERS === "off") {
    return {
      ok: false,
      unsure: false,
      error: "Reminders are turned off on this server.",
    };
  }
  const problem = targetProblem(to.channel, to.target);
  if (problem) return { ok: false, unsure: false, error: problem };
  if (to.channel === "ntfy") {
    try {
      await assertResolvesPublic(new URL(to.target.trim()));
    } catch {
      return {
        ok: false,
        unsure: false,
        error: "The ntfy server's address isn't on the public internet.",
      };
    }
  }

  const { url, init } = request(to, message);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // Only a failure before anything was sent is certain (no such host,
    // nobody listening, a bad certificate). A timeout or a connection that
    // dropped may come after the server took it, so it's never retried.
    return neverLeft(error)
      ? { ok: false, unsure: false, error: "Couldn't reach it." }
      : {
          ok: false,
          unsure: true,
          error:
            "The connection ended before it answered, so it may or may not have arrived.",
        };
  }
  if (response.ok) return { ok: true };
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      unsure: false,
      error:
        to.channel === "ntfy"
          ? "ntfy refused it: the topic needs an access token, or this one is wrong."
          : "Discord refused it: the webhook was deleted or its address is wrong.",
    };
  }
  if (response.status === 404) {
    return {
      ok: false,
      unsure: false,
      error: "Nothing is at that address any more.",
    };
  }
  if (response.status === 429) {
    return {
      ok: false,
      unsure: false,
      error: "Too many sends: it asked to wait.",
    };
  }
  return {
    ok: false,
    unsure: false,
    error: `It answered ${response.status}.`,
  };
}
