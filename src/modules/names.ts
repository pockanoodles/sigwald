import type { ModuleManifest } from "@/modules/types";

/** The name where the full one doesn't fit: rail, top bar, bottom bar. */
export function shortNameOf(
  m: Pick<ModuleManifest, "name" | "shortName">
): string {
  return m.shortName ?? m.name;
}
