/**
 * What the Reminders module sends on one tick, decided without touching the
 * database or the network, so a test can run every rule.
 *
 * The rules are the product's: a reminder has to earn its interruption.
 * - A morning note names the one task to start (and how many more are due
 *   today), or says nothing on a day with nothing to do.
 * - A heads-up comes once before a real deadline (a time, not just a day).
 * - Nothing in quiet hours, nothing past the day's limit, and nothing about
 *   work that's late: Focus asks about that, once.
 * Each reminder has a key, sent at most once.
 */
import { formatInTimeZone } from "@/lib/date-utils";

export interface ReminderRules {
  /** "07:30" local, or null for no morning note. */
  morningAt: string | null;
  /** Hours before a deadline; 0 for no heads-ups. */
  headsUpHours: number;
  quietStart: string | null;
  quietEnd: string | null;
  dailyMax: number;
}

export interface TopTask {
  id: string;
  title: string;
  /** When it's due by, or null. */
  due: Date | null;
}

export interface UpcomingTask {
  id: string;
  title: string;
  due: Date;
  /**
   * Due on a day rather than at a time (a date with no time, or a day aimed at
   * after it slipped). Those get no heads-up: "due in 3 hours" at 9 PM would
   * only nag. The morning note counts them.
   */
  wholeDay: boolean;
}

export interface ReminderSnapshot {
  now: Date;
  timeZone: string;
  /** What Focus would show first, or null with nothing to do. */
  top: TopTask | null;
  /** Open tasks due today, the top one included. */
  dueToday: number;
  /** Open tasks due from now to the end of the heads-up window. */
  upcoming: UpcomingTask[];
  /** Keys already sent (or being sent). */
  sent: ReadonlySet<string>;
  /** How many were sent since today began where the person is. */
  sentToday: number;
}

export interface PlannedReminder {
  key: string;
  kind: "morning" | "heads-up";
  title: string;
  body: string;
  /** A task to open, or null for Focus. */
  taskId: string | null;
}

/** A morning note isn't sent more than this long after its time (the server was down). */
const MORNING_WINDOW_MINUTES = 180;

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Whether a local time falls in quiet hours, which may run past midnight. */
export function inQuietHours(
  minutes: number,
  quietStart: string | null,
  quietEnd: string | null
): boolean {
  if (!quietStart || !quietEnd) return false;
  const start = minutesOf(quietStart);
  const end = minutesOf(quietEnd);
  if (start === end) return false;
  return start < end
    ? minutes >= start && minutes < end
    : minutes >= start || minutes < end;
}

export function planReminders(
  rules: ReminderRules,
  snap: ReminderSnapshot
): PlannedReminder[] {
  const { now, timeZone } = snap;
  const day = formatInTimeZone(now, timeZone, "yyyy-MM-dd");
  const minutes = minutesOf(formatInTimeZone(now, timeZone, "HH:mm"));
  if (inQuietHours(minutes, rules.quietStart, rules.quietEnd)) return [];

  const planned: PlannedReminder[] = [];

  if (rules.morningAt && snap.top) {
    const key = `morning:${day}`;
    const since = minutes - minutesOf(rules.morningAt);
    if (since >= 0 && since < MORNING_WINDOW_MINUTES && !snap.sent.has(key)) {
      const due = snap.top.due
        ? ` (due ${formatInTimeZone(snap.top.due, timeZone, "EEE h:mm a")})`
        : "";
      const more =
        snap.dueToday - (isDueToday(snap.top, day, timeZone) ? 1 : 0);
      planned.push({
        key,
        kind: "morning",
        title: "Today",
        body:
          `First: ${snap.top.title}${due}.` +
          (more > 0 ? ` ${more} more due today.` : ""),
        taskId: null,
      });
    }
  }

  if (rules.headsUpHours > 0) {
    const horizon = now.getTime() + rules.headsUpHours * 3_600_000;
    const due = snap.upcoming
      .filter(
        (t) =>
          !t.wholeDay &&
          t.due.getTime() > now.getTime() &&
          t.due.getTime() <= horizon
      )
      .sort((a, b) => a.due.getTime() - b.due.getTime());
    for (const t of due) {
      // A moved deadline gets its own heads-up.
      const key = `due:${t.id}:${t.due.toISOString()}`;
      if (snap.sent.has(key)) continue;
      planned.push({
        key,
        kind: "heads-up",
        title: `Due ${formatInTimeZone(t.due, timeZone, "h:mm a")}`,
        body: t.title,
        taskId: t.id,
      });
    }
  }

  return planned.slice(0, Math.max(0, rules.dailyMax - snap.sentToday));
}

function isDueToday(task: TopTask, day: string, timeZone: string): boolean {
  return (
    task.due != null &&
    formatInTimeZone(task.due, timeZone, "yyyy-MM-dd") === day
  );
}
