/**
 * Every function every module has, by its stable id, with what it owns. Plain
 * data and pure functions, safe in the browser: the server's gate
 * (src/modules/gate.ts) and the client's (`useContribution`) both build on it.
 *
 * A function is live when its module is on (and, from the per-function
 * switches, when the person hasn't turned it off). Whatever a function owns,
 * its tasks, calendars and goal claims, is hidden whenever it isn't live, and
 * never deleted.
 */
import type { Prisma } from "@prisma/client";

import { MODULES } from "@/modules";
import type {
  FunctionId,
  ModuleFunction,
  ModuleHook,
  ModuleId,
  ModuleState,
} from "@/modules/types";

export interface RegisteredFunction extends ModuleFunction {
  module: ModuleId;
}

/** Every function, in catalog order. */
export const FUNCTIONS: readonly RegisteredFunction[] = MODULES.flatMap((m) =>
  m.description.functions.map((f) => ({ ...f, module: m.id }))
);

export function functionById(id: FunctionId): RegisteredFunction {
  const found = FUNCTIONS.find((f) => f.id === id);
  if (!found) throw new Error(`Unknown function: ${id}`);
  return found;
}

/** The function that fills this slot or runs this job for a module. */
export function functionOfHook(
  module: ModuleId,
  hook: ModuleHook
): FunctionId | undefined {
  return FUNCTIONS.find((f) => f.module === module && f.hooks.includes(hook))
    ?.id;
}

/**
 * The ids that are live for someone whose modules stand like this: every
 * function of a module that's on, but the switches they turned off in it.
 */
export function liveFunctionsOf(
  states: readonly (Pick<ModuleState, "id" | "on"> & {
    functionsOff?: readonly FunctionId[];
  })[]
): Set<FunctionId> {
  const on = new Set(states.filter((s) => s.on).map((s) => s.id));
  const off = new Set(states.flatMap((s) => s.functionsOff ?? []));
  return new Set(
    FUNCTIONS.filter((f) => on.has(f.module) && !(f.switch && off.has(f.id))).map((f) => f.id)
  );
}

/** The function that owns a task source ("CANVAS"), if any: none means the core's. */
export function ownerOfSource(
  source: string | null | undefined
): FunctionId | undefined {
  if (!source) return undefined;
  return FUNCTIONS.find((f) => f.owns?.sources?.includes(source))?.id;
}

/** The function that owns a calendar feed, by its URL's prefix ("school:…"). */
export function ownerOfFeed(
  url: string | null | undefined
): FunctionId | undefined {
  if (!url) return undefined;
  return FUNCTIONS.find((f) => f.owns?.feeds?.some((p) => url.startsWith(p)))
    ?.id;
}

/** The function that owns a goal's claim key ("course:123", "CANVAS"), if any. */
export function ownerOfClaim(key: string): FunctionId | undefined {
  return FUNCTIONS.find((f) =>
    f.owns?.claims?.some((c) => (c.endsWith(":") ? key.startsWith(c) : key === c))
  )?.id;
}

/** Every task source some function owns. */
export function ownedSources(): string[] {
  return FUNCTIONS.flatMap((f) => f.owns?.sources ?? []);
}

/** Every feed prefix some function owns. */
export function ownedFeedPrefixes(): string[] {
  return FUNCTIONS.flatMap((f) => f.owns?.feeds ?? []);
}

function notLive(live: ReadonlySet<FunctionId>): RegisteredFunction[] {
  return FUNCTIONS.filter((f) => !live.has(f.id));
}

/** Task sources whose function isn't live: their tasks stay stored but leave every list. */
export function hiddenSources(live: ReadonlySet<FunctionId>): string[] {
  return notLive(live).flatMap((f) => f.owns?.sources ?? []);
}

/** Feed prefixes whose function isn't live. */
export function hiddenFeedPrefixes(live: ReadonlySet<FunctionId>): string[] {
  return notLive(live).flatMap((f) => f.owns?.feeds ?? []);
}

/**
 * The tasks that are seen: every task but those a non-live function owns. A
 * task with no source (made by hand) always stays, which is why this can't be
 * a plain `notIn`: SQL's NOT IN drops nulls too.
 */
export function shownTaskWhere(
  live: ReadonlySet<FunctionId>
): Prisma.TaskWhereInput {
  const hidden = hiddenSources(live);
  if (hidden.length === 0) return {};
  return { OR: [{ source: null }, { source: { notIn: hidden } }] };
}

/**
 * The calendar feeds that are seen: every feed but those a non-live function
 * owns. A feed with no URL (one made in Sigwald) always stays: like NOT IN,
 * NOT on a null URL would drop it.
 */
export function shownFeedWhere(
  live: ReadonlySet<FunctionId>
): Prisma.CalendarFeedWhereInput {
  const hidden = hiddenFeedPrefixes(live);
  if (hidden.length === 0) return {};
  return {
    OR: [
      { url: null },
      { NOT: { OR: hidden.map((p) => ({ url: { startsWith: p } })) } },
    ],
  };
}

/** The calendar events that are seen: those in a seen feed. */
export function shownEventWhere(
  live: ReadonlySet<FunctionId>
): Prisma.CalendarEventWhereInput {
  const feed = shownFeedWhere(live);
  return Object.keys(feed).length === 0 ? {} : { feed };
}

/** Whether a goal's claim waits on a function that isn't live. */
export function claimPaused(
  key: string,
  live: ReadonlySet<FunctionId>
): boolean {
  const owner = ownerOfClaim(key);
  return owner !== undefined && !live.has(owner);
}
