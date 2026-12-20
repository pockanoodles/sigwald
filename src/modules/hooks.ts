/**
 * What the core asks of every module, and the events it raises for them to
 * hear (server only).
 */
import type { Prisma } from "@prisma/client";

import { logger } from "@/lib/logger";
import type { Db, DbTransaction } from "@/lib/prisma";
import type { SearchGroup, SearchQuery } from "@/lib/search/types";
import type { AttentionGoal } from "@/lib/sigwald/attention";
import type { RankSignals } from "@/lib/sigwald/rank-stage1";

import { MODULES } from "@/modules";
import { FUNCTIONS, functionOfHook, liveFunctionsOf } from "@/modules/functions";
import {
  type BriefingParts,
  type FactsRequest,
  type ModuleJob,
  SERVER_MODULES,
  type ServerContributions,
  type TaskFacts,
} from "@/modules/server";
import { loadModuleStates } from "@/modules/state";
import type { ClaimOption, FunctionId, ModuleId, ProofItem } from "@/modules/types";

type Live = ReadonlySet<FunctionId>;

/** Whether the function behind a module's slot or job is live. */
function liveHook(module: ModuleId, hook: string, live: Live): boolean {
  const fn = functionOfHook(module, hook);
  return fn !== undefined && live.has(fn);
}

/**
 * What a module contributes to the server while these functions are live:
 * only the slots and jobs of live functions. Every hook below asks this, so
 * a function that's off runs nothing.
 */
export function contributionsFor(module: ModuleId, live: Live): ServerContributions {
  const all = SERVER_MODULES[module];
  const out: Record<string, unknown> = {};
  for (const [slot, value] of Object.entries(all)) {
    if (slot === "jobs") continue;
    if (liveHook(module, slot, live)) out[slot] = value;
  }
  const jobs: ModuleJob[] = (all.jobs ?? []).filter((j) => liveHook(module, j.id, live));
  return { ...(out as ServerContributions), ...(jobs.length ? { jobs } : {}) };
}

/**
 * Whether a boss's proof waits on a function that isn't live: the function
 * that keeps proof items (Courses' gradebook) is off. Such a boss is neither
 * felled nor missed until it's back.
 */
export function proofPaused(live: Live): boolean {
  return proofWaitsOn(live) !== undefined;
}

/** The module a boss's proof waits on, if it waits (`proofPaused`). */
export function proofWaitsOn(live: Live): ModuleId | undefined {
  return FUNCTIONS.find((f) => f.hooks.includes("proofItems") && !live.has(f.id))?.module;
}

/**
 * Some of a person's tasks were created or changed (all of them when
 * `taskIds` is missing): each live module keeps its own data in step —
 * Ladder files them under the goals that claim them. A module that's off
 * hears nothing; turning it back on runs this for every task
 * (`functionsCameOn`), so it catches up.
 */
export async function tasksChanged(
  db: Db | DbTransaction,
  userId: string,
  taskIds?: string[]
): Promise<void> {
  if (taskIds && taskIds.length === 0) return;
  const live = liveFunctionsOf(await loadModuleStates(userId, db));
  for (const m of MODULES) {
    await contributionsFor(m.id, live).afterTasksChange?.(db, userId, taskIds);
  }
}

/**
 * Some of a person's functions came back on: bring them current. Past facts
 * fill in, to-dos start from now. Filing runs over every task here; each
 * module's jobs reconcile from scratch on the next sync tick, and the Canvas
 * sync files everything again when it lands.
 */
export async function functionsCameOn(db: Db, userId: string): Promise<void> {
  await tasksChanged(db, userId);
}

/**
 * What the modules a person has on add to these tasks, merged per task.
 * Callers spread an entry onto its task without reading it.
 */
export async function moduleTaskFacts(
  db: Db,
  userId: string,
  tasks: FactsRequest[],
  live: Live
): Promise<Map<string, TaskFacts>> {
  const merged = new Map<string, TaskFacts>();
  if (tasks.length === 0) return merged;
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).taskFacts;
    if (!ask) continue;
    for (const [id, facts] of await ask(db, userId, tasks)) {
      merged.set(id, { ...merged.get(id), ...facts });
    }
  }
  return merged;
}

/**
 * What the modules a person has on tell Focus's ranking about each task: the
 * strongest lift any of them gives it, and its stakes from the one that owns
 * it.
 */
export async function moduleRankSignals(
  db: Db,
  userId: string,
  taskIds: string[],
  live: Live
): Promise<Map<string, RankSignals>> {
  const merged = new Map<string, RankSignals>();
  if (taskIds.length === 0) return merged;
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).rankSignals;
    if (!ask) continue;
    for (const [id, signals] of await ask(db, userId, taskIds)) {
      const had = merged.get(id);
      const lift =
        had?.lift != null && signals.lift != null
          ? Math.max(had.lift, signals.lift)
          : (signals.lift ?? had?.lift);
      merged.set(id, { ...had, ...signals, lift });
    }
  }
  return merged;
}

/**
 * Every key a goal can claim each task by that a live function supplies. A
 * goal holding a key of a function that's off waits on it
 * (`claimPaused`), so a key missing here never unfiles anything.
 */
export async function moduleClaimKeys(
  db: Db | DbTransaction,
  userId: string,
  taskIds: string[],
  live: Live
): Promise<Map<string, string[]>> {
  const keys = new Map<string, string[]>();
  if (taskIds.length === 0) return keys;
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).claimKeys;
    if (!ask) continue;
    for (const [id, more] of await ask(db, userId, taskIds)) {
      keys.set(id, [...(keys.get(id) ?? []), ...more]);
    }
  }
  return keys;
}

/**
 * What live functions keep that a boss can name as proof (these refs, or all
 * of them). While the one that keeps it is off, the boss waits
 * (`proofPaused`) instead of reading as unproven.
 */
export async function moduleProofItems(
  db: Db | DbTransaction,
  userId: string,
  live: Live,
  refs?: string[]
): Promise<ProofItem[]> {
  if (refs && refs.length === 0) return [];
  const items: ProofItem[] = [];
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).proofItems;
    if (ask) items.push(...(await ask(db, userId, refs)));
  }
  return items;
}

/**
 * Every claim live functions offer goals beyond whole sources. Two modules
 * can offer the same key: the first in catalog order names it.
 */
export async function moduleClaimOptions(
  db: Db,
  userId: string,
  live: Live
): Promise<ClaimOption[]> {
  const options: ClaimOption[] = [];
  const keys = new Set<string>();
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).claimOptions;
    if (!ask) continue;
    for (const option of await ask(db, userId)) {
      if (keys.has(option.key)) continue;
      keys.add(option.key);
      options.push(option);
    }
  }
  return options;
}

/**
 * What the modules a person has on find for the top bar's search, in catalog
 * order. A module whose search fails drops out rather than failing the rest.
 */
export async function moduleSearch(
  db: Db,
  userId: string,
  q: SearchQuery,
  live: Live
): Promise<SearchGroup[]> {
  const asked = MODULES.flatMap((m) => {
    const search = contributionsFor(m.id, live).search;
    return search
      ? [{ id: m.id, answer: search(db, userId, q) }]
      : [];
  });
  const answers = await Promise.allSettled(asked.map((a) => a.answer));
  return answers.flatMap((a, i) => {
    if (a.status === "fulfilled") return a.value;
    logger.error(
      "Module search failed",
      {
        module: asked[i].id,
        error: a.reason instanceof Error ? a.reason.message : String(a.reason),
      },
      "ModuleSearch"
    );
    return [];
  });
}

/**
 * What live functions add to "open work" beyond the core's own rules
 * (Courses: no task of an ended course), as filters to AND onto it.
 */
export function moduleOpenTaskWhere(live: Live): Prisma.TaskWhereInput[] {
  return MODULES.flatMap((m) => {
    const where = contributionsFor(m.id, live).openTaskWhere;
    return where ? [where] : [];
  });
}

/**
 * What live functions add to Focus's daily briefing, merged in catalog
 * order. Callers spread it over their own defaults, so a part nobody fills
 * reads as empty.
 */
export async function moduleBriefing(
  db: Db,
  userId: string,
  ctx: { now: Date; timeZone: string },
  live: Live
): Promise<Partial<BriefingParts>> {
  let merged: Partial<BriefingParts> = {};
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).briefing;
    if (ask) merged = { ...merged, ...(await ask(db, userId, ctx)) };
  }
  return merged;
}

/**
 * The goals live functions say each task serves, for the attention list.
 * Nothing live, no goals: the list then doesn't speak of them.
 */
export async function moduleAttentionGoals(
  db: Db,
  userId: string,
  taskIds: string[],
  live: Live
): Promise<Map<string, AttentionGoal[]>> {
  const merged = new Map<string, AttentionGoal[]>();
  if (taskIds.length === 0) return merged;
  for (const m of MODULES) {
    const ask = contributionsFor(m.id, live).attentionGoals;
    if (!ask) continue;
    for (const [id, goals] of await ask(db, userId, taskIds)) {
      merged.set(id, [...(merged.get(id) ?? []), ...goals]);
    }
  }
  return merged;
}
