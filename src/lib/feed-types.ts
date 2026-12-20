/**
 * Feeds whose events can't be changed in Sigwald. The calendar store and the
 * event routes both ask this, so the rule lives in one place.
 *
 * An iCal subscription mirrors a document someone else publishes, so an edit
 * made here would be undone by the next sync. A calendar a module builds from
 * what you enter elsewhere (a projection: School's classes, from their
 * meetings) moves only there: a class moves by changing its meeting, never
 * its event. A module's LOCAL calendar (Work's shifts) is written in place
 * like any other.
 *
 * A deny-list on purpose: every other feed keeps the writes it has always had.
 */
import { ownerOfFeed } from "@/modules/functions";

/** The types a person's own calendars have. Any other type is a module's projection. */
export const PERSON_FEED_TYPES: readonly string[] = [
  "LOCAL",
  "ICAL",
  "GOOGLE",
  "OUTLOOK",
  "CALDAV",
];

export function isReadOnlyFeed(feed: {
  type?: string | null;
  url?: string | null;
}): boolean {
  if (feed.type === "ICAL") return true;
  return ownerOfFeed(feed.url) !== undefined && feed.type !== "LOCAL";
}
