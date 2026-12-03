/**
 * What a person can do with a task, as the interaction log records it
 * (POST /api/sigwald/focus/interact, `lib/sigwald/focus-interaction.ts`).
 * One list for the server's validation and every button that sends one.
 *
 * Pure, and safe in the browser.
 */
export const TASK_ACTIONS = [
  "COMPLETED",
  "SKIPPED",
  "SURFACED",
  /** Let it go without doing it: it leaves every list and earns nothing. */
  "DROPPED",
  /** Undo a drop. */
  "RESTORED",
  /** A task that slipped past its due: "this week". */
  "KEPT",
] as const;

export type TaskAction = (typeof TASK_ACTIONS)[number];

/**
 * Sends one action for a task. Throws with the server's own words when it
 * refuses (a task its module plans again can't be dropped).
 */
export async function sendTaskAction(
  taskId: string,
  action: TaskAction,
  sessionId: string
): Promise<void> {
  const res = await fetch("/api/sigwald/focus/interact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      taskId,
      action,
      sessionId,
      clientTimezone:
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : undefined,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      message?: string;
      error?: string;
    };
    throw new Error(body.message ?? body.error ?? "That didn't go through");
  }
}
