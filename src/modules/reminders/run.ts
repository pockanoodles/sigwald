/**
 * The Reminders module's job: one person's pass on each sync tick. It reads
 * what Focus would show, asks `planReminders` what's due to go out, and sends
 * each through the one way out (`lib/notify/send.ts`).
 *
 * Each reminder's key is claimed in `ReminderSent` before it's sent, so two
 * ticks can't both send it. A send that clearly failed gives the claim back
 * to try again next tick; one that may have arrived (it timed out) keeps it,
 * so nobody gets a reminder twice.
 */
import { formatInTimeZone, newDate, startOfDayIn } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { type ReminderChannel, sendReminder } from "@/lib/notify/send";
import { prisma } from "@/lib/prisma";
import { dateOnlyDay } from "@/lib/sigwald/due";
import { buildFocusQueueCore } from "@/lib/sigwald/focus-queue-core";

import {
  type PlannedReminder,
  type ReminderSnapshot,
  type UpcomingTask,
  planReminders,
} from "./plan";

const LOG_SOURCE = "Reminders";
/** The ledger keeps a month, for the daily count and the once-only keys. */
const KEEP_DAYS = 30;

/** Where tapping a reminder goes. */
export function reminderUrl(taskId: string | null): string {
  const base =
    process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "";
  const path = taskId ? `/focus?task=${encodeURIComponent(taskId)}` : "/focus";
  return base ? new URL(path, base).toString() : path;
}

async function snapshot(
  userId: string,
  now: Date,
  headsUpHours: number
): Promise<Omit<ReminderSnapshot, "sent" | "sentToday">> {
  const core = await buildFocusQueueCore(userId);
  const { timeZone } = core;
  const today = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  const rows = new Map(core.rows.map((r) => [r.id, r]));

  // The morning note never names late work: Focus asks about that, once.
  const first =
    core.ordered.find((t) => !core.rests.has(t.id) && !t.slipped) ?? null;
  const top = first
    ? { id: first.id, title: first.title, due: first.dueDate ?? null }
    : null;
  const dueToday = core.filtered.filter(
    (t) =>
      !t.slipped &&
      t.dueDate != null &&
      formatInTimeZone(t.dueDate, timeZone, "yyyy-MM-dd") === today
  ).length;

  const horizon = now.getTime() + headsUpHours * 3_600_000;
  const upcoming: UpcomingTask[] = core.filtered.flatMap((t) => {
    const row = rows.get(t.id);
    if (!row || !t.dueDate) return [];
    const due = new Date(t.dueDate);
    if (due.getTime() <= now.getTime() || due.getTime() > horizon) return [];
    return [
      {
        id: t.id,
        title: t.title,
        due,
        wholeDay:
          row.aimBy != null ||
          (row.dueDate != null &&
            dateOnlyDay(row.dueDate, row.source, timeZone) != null),
      },
    ];
  });

  return { now, timeZone, top, dueToday, upcoming };
}

/** One person's pass. Cheap when nothing is set up or nothing is due. */
export async function runReminders(userId: string): Promise<number> {
  const settings = await prisma.reminderSettings.findUnique({
    where: { userId },
  });
  if (!settings?.target) return 0;

  const now = newDate();
  await prisma.reminderSent.deleteMany({
    where: {
      userId,
      sentAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) },
    },
  });

  const snap = await snapshot(userId, now, settings.headsUpHours);
  const ledger = await prisma.reminderSent.findMany({
    where: { userId },
    select: { key: true, sentAt: true },
  });
  const dayStart = startOfDayIn(
    formatInTimeZone(now, snap.timeZone, "yyyy-MM-dd"),
    snap.timeZone
  );
  const planned = planReminders(settings, {
    ...snap,
    sent: new Set(ledger.map((l) => l.key)),
    sentToday: ledger.filter((l) => l.sentAt >= dayStart).length,
  });

  let sent = 0;
  for (const reminder of planned) {
    if (await deliver(userId, settings, reminder)) sent += 1;
  }
  return sent;
}

async function deliver(
  userId: string,
  settings: { channel: string; target: string | null; token: string | null },
  reminder: PlannedReminder
): Promise<boolean> {
  // Claim it first: a second tick that plans the same reminder fails here.
  const claimed = await prisma.reminderSent
    .create({ data: { userId, key: reminder.key } })
    .then(() => true)
    .catch(() => false);
  if (!claimed) return false;

  const result = await sendReminder(
    {
      channel: settings.channel as ReminderChannel,
      target: settings.target ?? "",
      token: settings.token,
    },
    {
      title: reminder.title,
      body: reminder.body,
      url: reminderUrl(reminder.taskId),
    }
  );
  if (result.ok) {
    await prisma.reminderSettings.update({
      where: { userId },
      data: { lastError: null, lastSentAt: newDate() },
    });
    return true;
  }
  if (!result.unsure) {
    await prisma.reminderSent.deleteMany({
      where: { userId, key: reminder.key },
    });
  }
  await prisma.reminderSettings.update({
    where: { userId },
    data: { lastError: result.error },
  });
  logger.warn(
    "Reminder not sent",
    { kind: reminder.kind, error: result.error, unsure: String(result.unsure) },
    LOG_SOURCE
  );
  return false;
}
