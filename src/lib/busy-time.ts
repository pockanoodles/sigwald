/**
 * What counts as busy, for the scheduler and availability alike.
 *
 * Busy never goes beyond what you see (Kaito, 2026-12-14). Calendars: the
 * ones chosen in Auto Schedule, or every shown calendar when none is chosen,
 * and always a module's own calendar (Classes, a job's shifts) while it's
 * shown. A calendar the gate hides (its function is off) or that you hid is
 * never busy. Events: not cancelled, not marked free (TRANSPARENT), not
 * all-day (a birthday or a holiday marks a day; it doesn't fill it).
 */
import { parseSelectedCalendars } from "@/lib/autoSchedule";

import { ownedFeedPrefixes } from "@/modules/functions";
import type { Gate } from "@/modules/gate";

export async function busyFeedIds(
  gate: Gate,
  selectedCalendars: string | null | undefined
): Promise<string[]> {
  const selected = parseSelectedCalendars(selectedCalendars ?? "[]");
  const feeds = await gate.db.calendarFeed.findMany({
    where: {
      userId: gate.userId,
      OR: [
        selected.length > 0 ? { id: { in: selected } } : { enabled: true },
        {
          enabled: true,
          OR: ownedFeedPrefixes().map((p) => ({ url: { startsWith: p } })),
        },
      ],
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
