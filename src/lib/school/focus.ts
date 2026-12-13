/**
 * Classes as Focus shows them: today's list and the next one, with their
 * times read in the person's zone on the server, so the page never guesses.
 */
import {
  dayIn,
  endOfDayIn,
  formatInTimeZone,
  startOfDayIn,
} from "@/lib/date-utils";
import {
  type ClassToday,
  classesBetween,
  nextClass,
} from "@/lib/school/schedule";

import { isModuleOn } from "@/modules/state";

import type { ClassBrief } from "@/types/focus-briefing";

function brief(c: ClassToday, now: Date, timeZone: string): ClassBrief {
  const start = new Date(c.start);
  const end = new Date(c.end);
  const sameHalf =
    formatInTimeZone(start, timeZone, "a") ===
    formatInTimeZone(end, timeZone, "a");
  const time = `${formatInTimeZone(start, timeZone, sameHalf ? "h:mm" : "h:mm a")}–${formatInTimeZone(end, timeZone, "h:mm a")}`;
  let when: string;
  if (start <= now && end > now) {
    when = "now";
  } else if (end <= now) {
    when = "done";
  } else if (dayIn(start, timeZone) === dayIn(now, timeZone)) {
    const mins = Math.ceil((start.getTime() - now.getTime()) / 60_000);
    when =
      mins < 90
        ? `in ${mins}m`
        : `at ${formatInTimeZone(start, timeZone, "h:mm a")}`;
  } else {
    when = formatInTimeZone(start, timeZone, "EEE h:mm a");
  }
  return { ...c, time, when };
}

export async function classBriefs(
  userId: string,
  now: Date,
  timeZone: string
): Promise<{ today: ClassBrief[]; next: ClassBrief | null }> {
  if (!(await isModuleOn(userId, "courses"))) return { today: [], next: null };
  const day = dayIn(now, timeZone);
  const [today, next] = await Promise.all([
    classesBetween(
      userId,
      startOfDayIn(day, timeZone),
      endOfDayIn(day, timeZone)
    ),
    nextClass(userId, now),
  ]);
  return {
    today: today.map((c) => brief(c, now, timeZone)),
    next: next ? brief(next, now, timeZone) : null,
  };
}
