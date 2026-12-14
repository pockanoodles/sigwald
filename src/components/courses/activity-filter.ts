/**
 * Which Canvas activity rows the Activity sheet lists. With Unseen only on, a
 * seen row drops out, except the one you're on: it was unseen when you
 * picked it, and reading it mustn't pull it out from under you. It goes once
 * you move off it.
 */
export function isListed(
  item: { id: string; seenAt: string | null },
  unseenOnly: boolean,
  selected: string | null
): boolean {
  return !unseenOnly || !item.seenAt || item.id === selected;
}

/**
 * The selection to keep when Unseen only turns on. A row you'd already seen
 * before turning it on isn't one you're reading under the filter, so it lets
 * go, and the list and pane show what's actually unseen.
 */
export function selectionWhenUnseenOnly(
  items: readonly { id: string; seenAt: string | null }[],
  selected: string | null
): string | null {
  if (!selected) return null;
  const item = items.find((i) => i.id === selected);
  return item && !item.seenAt ? selected : null;
}
