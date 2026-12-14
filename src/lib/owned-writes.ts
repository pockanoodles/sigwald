/**
 * Who owns a task or a calendar is read off the row itself: a task's
 * `source`, a feed's `url` (src/modules/functions.ts). So nobody writes those
 * by hand into a function's namespace, or a forged row would hide and show
 * with a module it never came from, and a module's own row could be moved
 * out from under it. These answer the API's 400 message, or null when the
 * write is fine.
 */
import { PERSON_FEED_TYPES } from "@/lib/feed-types";

import { ownedFeedPrefixes, ownedSources } from "@/modules/functions";

/**
 * Setting a task's source to one a function owns, or changing the source of
 * a task a function owns. Sending the source a task already has (clients echo
 * whole tasks back) is no change.
 */
export function ownedSourceRefusal(
  next: unknown,
  current?: string | null
): string | null {
  if (next === undefined || next === (current ?? null)) return null;
  const owned = ownedSources();
  if (typeof next === "string" && owned.includes(next)) {
    return `source ${next} belongs to a module`;
  }
  if (current && owned.includes(current)) {
    return `this task's source belongs to a module`;
  }
  return null;
}

/**
 * Giving a calendar a URL a function owns, or a type that isn't one of a
 * person's own (a module's projection, like School's classes).
 */
export function ownedFeedRefusal(feed: {
  url?: unknown;
  type?: unknown;
}): string | null {
  const { url, type } = feed;
  if (typeof url === "string" && ownedFeedPrefixes().some((p) => url.startsWith(p))) {
    return "that calendar URL belongs to a module";
  }
  if (type !== undefined && !PERSON_FEED_TYPES.includes(String(type))) {
    return `calendar type ${String(type)} belongs to a module`;
  }
  return null;
}
