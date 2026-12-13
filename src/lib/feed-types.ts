/**
 * Feeds whose events can't be changed in Sigwald. An iCal subscription mirrors a
 * document someone else publishes, so an edit made here would be undone by the
 * next sync. The calendar store and the event routes both ask this, so the
 * rule lives in one place.
 *
 * The SCHOOL feed is the class schedule's projection (lib/school/schedule.ts):
 * a class moves by changing its meeting, never its event.
 *
 * A deny-list on purpose: every other type, including the LOCAL feeds modules
 * own, keeps the writes it has always had.
 */
export const SCHOOL_FEED_TYPE = "SCHOOL";

const READ_ONLY_FEED_TYPES = new Set(["ICAL", SCHOOL_FEED_TYPE]);

export function isReadOnlyFeedType(type: string | null | undefined): boolean {
  return type != null && READ_ONLY_FEED_TYPES.has(type);
}
