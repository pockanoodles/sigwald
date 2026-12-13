import type { ModuleManifest, ModuleShelf } from "@/modules/types";

/** Which look the Modules tab has: the card grid (default) or the datasheet. */
export type ModulesView = "grid" | "list";

export const VIEW_KEY = "sigwald.modules.view";
export const DEFAULT_VIEW: ModulesView = "grid";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

/** The remembered view, or the grid when nothing (or nonsense) is stored. */
export function readView(storage: ReadStorage | null): ModulesView {
  try {
    const v = storage?.getItem(VIEW_KEY);
    return v === "list" || v === "grid" ? v : DEFAULT_VIEW;
  } catch {
    return DEFAULT_VIEW;
  }
}

export function writeView(storage: WriteStorage | null, view: ModulesView) {
  try {
    storage?.setItem(VIEW_KEY, view);
  } catch {
    // Private mode or a full quota: the choice just isn't remembered.
  }
}

/** What a module exposes: one per line of what it adds to the core. */
export function functionCount(m: Pick<ModuleManifest, "adds">): number {
  return m.adds.length;
}

/** "3 functions active", "1 function active", or null when there are none. */
export function functionsLabel(count: number): string | null {
  if (count <= 0) return null;
  return `${count} ${count === 1 ? "function" : "functions"} active`;
}

/** The modules on one shelf, or all of them for `null` ("All"). */
export function filterByShelf<T extends { shelf: ModuleShelf }>(
  modules: readonly T[],
  shelf: ModuleShelf | null
): T[] {
  return shelf ? modules.filter((m) => m.shelf === shelf) : [...modules];
}
