import courses from "@/modules/courses/manifest";
import ladder from "@/modules/ladder/manifest";
import type {
  ClaimOption,
  ModuleId,
  ModuleListing,
  ModuleManifest,
  ModuleState,
} from "@/modules/types";
import work from "@/modules/work/manifest";

/**
 * Every module this build ships, in catalog order. Plain data, so the rail,
 * the server and middleware can all import it. A module someone has never
 * touched takes its place in the rail from this order.
 */
export { cleanNickname, labelOf, shortNameOf } from "@/modules/names";

export const MODULES: readonly ModuleManifest[] = [ladder, work, courses];

export function isModuleId(id: string): id is ModuleId {
  return MODULES.some((m) => m.id === id);
}

export function moduleById(id: ModuleId): ModuleManifest {
  const found = MODULES.find((m) => m.id === id);
  if (!found) throw new Error(`Unknown module: ${id}`);
  return found;
}

/** The module whose rail entry is this path, if any. */
export function moduleForPath(pathname: string): ModuleManifest | undefined {
  return MODULES.find(
    (m) =>
      m.page &&
      (pathname === m.page.href || pathname.startsWith(`${m.page.href}/`))
  );
}

/** The module that owns a task source ("CANVAS" → courses), if any. */
export function moduleForSource(
  source: string | null | undefined
): ModuleManifest | undefined {
  if (!source) return undefined;
  return MODULES.find((m) => m.sources.includes(source));
}

/** The whole sources modules let a goal claim ("All Canvas work"), in catalog order. */
export function sourceClaims(): ClaimOption[] {
  return MODULES.flatMap((m) =>
    Object.entries(m.claimLabels ?? {}).map(([key, label]) => ({
      key,
      label,
      title: `Every task ${m.name} adds`,
    }))
  );
}

interface ModuleRow {
  moduleId: string;
  enabled: boolean;
  position: number;
  nickname?: string | null;
}

/**
 * Each module as one person has it: their row where they have one, the
 * module's default where they don't. Rows for modules this build no longer
 * ships are ignored. Sorted the way the rail lists them.
 */
export function resolveModuleStates(rows: readonly ModuleRow[]): ModuleState[] {
  return MODULES.map((m, index) => {
    const row = rows.find((r) => r.moduleId === m.id);
    return row
      ? {
          id: m.id,
          on: row.enabled,
          position: row.position,
          saved: true,
          nickname: row.nickname ?? null,
        }
      : {
          id: m.id,
          on: m.defaultOn,
          position: index,
          saved: false,
          nickname: null,
        };
  }).sort(
    (a, b) =>
      a.position - b.position ||
      MODULES.findIndex((m) => m.id === a.id) -
        MODULES.findIndex((m) => m.id === b.id)
  );
}

/** What GET /api/modules answers: each module whole, as this person has it. */
export function listingsOf(states: readonly ModuleState[]): ModuleListing[] {
  return states.map(({ id, ...state }) => ({ ...moduleById(id), ...state }));
}

/**
 * Whether a person can drop a task from this source: anything but a task a
 * module plans again on its own cadence (`repeats`).
 */
export function canDrop(source: string | null | undefined): boolean {
  return !MODULES.some((m) => source != null && m.repeats?.includes(source));
}

/** Task sources whose module is off: their tasks stay stored but leave every list. */
export function hiddenSourcesOf(states: readonly ModuleState[]): string[] {
  return states.filter((s) => !s.on).flatMap((s) => moduleById(s.id).sources);
}

/** Whether these ids name every module this build ships, once each. */
export function isModuleOrder(ids: readonly unknown[]): ids is ModuleId[] {
  return (
    ids.length === MODULES.length &&
    new Set(ids).size === ids.length &&
    ids.every((id) => typeof id === "string" && isModuleId(id))
  );
}

/** The order after dragging the module at `from` to `to`. */
export function moveInOrder<T>(order: readonly T[], from: number, to: number): T[] {
  const next = [...order];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
