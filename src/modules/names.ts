import type { ModuleManifest } from "@/modules/types";

/** The longest nickname a module takes: it has to fit the rail. */
export const NICKNAME_MAX = 24;

/** The name where the full one doesn't fit: rail, top bar, bottom bar. */
export function shortNameOf(
  m: Pick<ModuleManifest, "name" | "shortName">
): string {
  return m.shortName ?? m.name;
}

/**
 * What a person sees a module called in the rail, top bar, bottom bar and
 * ⌘K: their nickname for it when they've set one, else its short name. The
 * Modules page shows the real name, so a nickname never hides what a module is.
 */
export function labelOf(
  m: Pick<ModuleManifest, "name" | "shortName">,
  nickname: string | null | undefined
): string {
  return nickname ?? shortNameOf(m);
}

/**
 * A nickname as it's stored: trimmed, inner runs of space collapsed, and
 * null when it's empty (back to the module's own name). Undefined when it
 * can't be one: not a string, or longer than NICKNAME_MAX.
 */
export function cleanNickname(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length === 0) return null;
  return clean.length <= NICKNAME_MAX ? clean : undefined;
}
