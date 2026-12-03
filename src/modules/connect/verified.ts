/**
 * Connectors checked against a real account, with what was checked. A
 * connector module can be `ready` only once it's here
 * (src/modules/connect/__tests__/catalog.test.ts); until then it's beta or
 * parked. `npm run verify:connector -- <module>` runs the check.
 *
 * The checklist: open work there becomes a task (or busy time); finishing
 * it there makes the task done; unassigning or deleting it makes it gone; a
 * wrong token gives a plain error; the service's rate limit is respected.
 */
import type { ModuleId } from "@/modules/types";

export interface Verification {
  /** The day it passed, "2026-12-05". */
  on: string;
  /** Who ran it. */
  by: string;
  /** What was checked, in plain words: each point of the checklist that held. */
  checked: readonly string[];
}

export const VERIFIED: Partial<Record<ModuleId, Verification>> = {};
