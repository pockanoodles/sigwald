/**
 * Delay, Focus's one "not now": a task rests SKIP_COOLDOWN_HOURS (and counts
 * a skip, so dodged work still escalates). When that rest would run past the
 * end of today's work hours, it rests until tomorrow's work-hour start
 * instead: a task delayed at 4 PM shouldn't come back at 8 PM. Returns the
 * instant to put it off until, or null when the plain rest is enough.
 *
 * The overnight target is cut to the task's own safety cutoff (its effort
 * plus slack before the due, `restLeadMinutes`): a put-off hides the task
 * from lists, so it must end by then itself; `restOf` caps only the rest.
 */
import { fromZonedTime } from "date-fns-tz";

import { dayIn, shiftDay } from "@/lib/date-utils";
import {
  SKIP_COOLDOWN_HOURS,
  restLeadMinutes,
} from "@/lib/sigwald/rank-stage1";

const pad2 = (n: number) => String(n).padStart(2, "0");

export function delayUntil(
  now: Date,
  timeZone: string,
  workHourStart: number,
  workHourEnd: number,
  task: { dueDate?: Date | null; duration?: number | null } = {}
): Date | null {
  const today = dayIn(now, timeZone);
  const endOfWork = fromZonedTime(
    `${today}T${pad2(workHourEnd)}:00:00`,
    timeZone
  );
  const rested = new Date(now.getTime() + SKIP_COOLDOWN_HOURS * 3_600_000);
  if (rested <= endOfWork) return null;
  const target = fromZonedTime(
    `${shiftDay(today, 1)}T${pad2(workHourStart)}:00:00`,
    timeZone
  );
  const due = task.dueDate ? new Date(task.dueDate) : null;
  if (due && due > now) {
    const latest = new Date(
      due.getTime() -
        restLeadMinutes({ duration: task.duration ?? null }) * 60_000
    );
    if (latest < target) return latest > rested ? latest : null;
  }
  return target;
}
