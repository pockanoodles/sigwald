"use client";

import { useMemo } from "react";

import { MODULES } from "@/modules";
import { CLIENT_MODULES, slotLive } from "@/modules/client";
import type { ModuleId } from "@/modules/types";
import { useLiveFunctions } from "@/store/modules";

import type { TasksLens } from "./lens";

// Read on first use, not at import: the registry imports module components,
// and those import parts of the Tasks page that import this file.
let lensHooks: Array<{ id: ModuleId; useLens: (live: boolean) => TasksLens | null }> | null =
  null;
const lensHooksOf = () =>
  (lensHooks ??= MODULES.flatMap((m) => {
    const useLens = CLIENT_MODULES[m.id].useTasksLens;
    return useLens ? [{ id: m.id, useLens }] : [];
  }));

const onlyOn = (lenses: (TasksLens | null)[]) =>
  lenses.filter((l): l is TasksLens => l !== null);

/** The lenses whose function is live, in the registry's order. */
export function useTasksLenses(): TasksLens[] {
  const live = useLiveFunctions();
  // One hook per module that has one, in the same order on every render.
  const perModule = lensHooksOf().map(({ id, useLens }) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useLens(slotLive(id, "useTasksLens", live))
  );
  // A fixed-length list, so the memo only moves when a module's lens does.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => onlyOn(perModule), perModule);
}
