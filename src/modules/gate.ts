/**
 * The gate: what of each module is live for one person (server only). Every
 * contribution, job, route and owned read in the core goes through it, and
 * nothing else in the core checks a module or a function by hand. It's
 * keyed by function id (src/modules/functions.ts), so it can grow into each
 * module's permission boundary: what a module may read and write.
 *
 * No Next.js imports, so the sync worker uses it too; the API's 409 lives in
 * src/modules/api.ts.
 */
import { prisma, type Db } from "@/lib/prisma";

import { moduleById } from "@/modules";
import {
  functionById,
  liveFunctionsOf,
  shownEventWhere,
  shownFeedWhere,
  shownTaskWhere,
} from "@/modules/functions";
import { loadModuleStates } from "@/modules/state";
import type { FunctionId, ModuleState } from "@/modules/types";

export interface Gate {
  userId: string;
  /** Each module as this person has it, for naming one ("Waiting on School"). */
  states: readonly ModuleState[];
  /** Every function that's live. */
  live: ReadonlySet<FunctionId>;
  isLive: (id: FunctionId) => boolean;
  /**
   * A database client that sees only what's live: tasks, calendar feeds and
   * events a function owns leave every read, update and delete while it's
   * off. Writes that create rows are untouched. Read through it everywhere
   * in the core; only a module's own code, for its own data, reads around it.
   */
  db: Db;
}

/** Operations whose `where` the gate narrows. Creates and upserts name their row. */
const NARROWED = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);

type Where = Record<string, unknown>;

/** `where` and the gate's filter, both. Keeps a unique key at the top, so findUnique stays valid. */
export function narrow(where: Where | undefined, shown: Where): Where {
  if (Object.keys(shown).length === 0) return where ?? {};
  const and = where?.AND;
  return {
    ...where,
    AND: [...(Array.isArray(and) ? and : and ? [and] : []), shown],
  };
}

interface QueryCall {
  operation: string;
  args: unknown;
  query: (args: never) => Promise<unknown>;
}

function scope(shown: Where) {
  return ({ operation, args, query }: QueryCall) => {
    if (!NARROWED.has(operation)) return query(args as never);
    const a = args as { where?: Where };
    return query({ ...a, where: narrow(a.where, shown) } as never);
  };
}

function gatedClient(live: ReadonlySet<FunctionId>): Db {
  const client = prisma.$extends({
    name: "gate",
    query: {
      task: { $allOperations: scope(shownTaskWhere(live) as Where) },
      calendarFeed: { $allOperations: scope(shownFeedWhere(live) as Where) },
      calendarEvent: { $allOperations: scope(shownEventWhere(live) as Where) },
    },
  });
  // A query extension narrows rows and changes no types, so the gated client
  // is the plain one to everything that takes a Db.
  return client as unknown as Db;
}

/** The gate for someone whose modules stand like this. */
export function gateOf(userId: string, states: readonly ModuleState[]): Gate {
  const live = liveFunctionsOf(states);
  return {
    userId,
    states,
    live,
    isLive: (id) => live.has(id),
    db: gatedClient(live),
  };
}

/** One person's gate, from one query. Build it once per request and pass it down. */
export async function loadGate(userId: string): Promise<Gate> {
  return gateOf(userId, await loadModuleStates(userId));
}

/** Everyone a function is live for, for work that runs per person (module jobs). */
export async function usersWithLive(id: FunctionId): Promise<string[]> {
  const owner = functionById(id).module;
  if (moduleById(owner).defaultOn) {
    const [users, off] = await Promise.all([
      prisma.user.findMany({ select: { id: true } }),
      prisma.userModule.findMany({
        where: { moduleId: owner, enabled: false },
        select: { userId: true },
      }),
    ]);
    const offIds = new Set(off.map((r) => r.userId));
    return users.map((u) => u.id).filter((userId) => !offIds.has(userId));
  }
  const rows = await prisma.userModule.findMany({
    where: { moduleId: owner, enabled: true },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}
