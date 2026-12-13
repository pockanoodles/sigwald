/**
 * What counts as busy, for the scheduler and availability alike.
 *
 * Calendars: the ones chosen in Auto Schedule, or every enabled calendar when
 * none is chosen, and always the classes feed while School is on (a class is
 * busy even with the feed hidden or left unchosen; with School off, never).
 * Events: not cancelled, not marked free (TRANSPARENT), not all-day (a
 * birthday or a holiday marks a day; it doesn't fill it).
 */
import { parseSelectedCalendars } from "@/lib/autoSchedule";
import { SCHOOL_FEED_TYPE } from "@/lib/feed-types";
import { prisma } from "@/lib/prisma";

import { isModuleOn } from "@/modules/state";

export async function busyFeedIds(
  userId: string,
  selectedCalendars: string | null | undefined
): Promise<string[]> {
  const selected = parseSelectedCalendars(selectedCalendars ?? "[]");
  // Classes belong to School: with it off they're stored but not busy.
  const school = await isModuleOn(userId, "courses");
  const feeds = await prisma.calendarFeed.findMany({
    where: {
      userId,
      OR: [
        selected.length > 0 ? { id: { in: selected } } : { enabled: true },
        ...(school ? [{ type: SCHOOL_FEED_TYPE }] : []),
      ],
      ...(school ? {} : { NOT: { type: SCHOOL_FEED_TYPE } }),
    },
    select: { id: true },
  });
  return feeds.map((f) => f.id);
}

export function isBusyEvent(e: {
  status?: string | null;
  transparency?: string | null;
  allDay?: boolean | null;
}): boolean {
  if (e.allDay) return false;
  if (e.status?.toUpperCase() === "CANCELLED") return false;
  if (e.transparency?.toUpperCase() === "TRANSPARENT") return false;
  return true;
}
