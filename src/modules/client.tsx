"use client";

import { type ComponentType, useMemo } from "react";

import type { IconType } from "react-icons";
import {
  HiOutlineBriefcase,
  HiOutlineCollection,
  HiOutlineFlag,
} from "react-icons/hi";

import { ConnectCanvasOffer } from "@/components/courses/ConnectCanvasOffer";
import { CourseActivityStatus } from "@/components/courses/CourseActivityStatus";
import {
  CoursesTopBarActions,
  CoursesTopBarViews,
} from "@/components/courses/CoursesTopBar";
import {
  LadderTopBarActions,
  LadderTopBarViews,
} from "@/components/ladder/LadderTopBar";
import {
  CanvasTaskBody,
  CanvasTaskContext,
  CanvasTaskPane,
} from "@/components/packet/TaskSlots";
import { CanvasLmsSettings } from "@/components/settings/CanvasLmsSettings";
import type { TasksLens } from "@/components/tasks/lens";

import type { FocusQueueTask } from "@/lib/sigwald/parse-task";

import { moduleForSource } from "@/modules";
import { functionOfHook } from "@/modules/functions";
import { useCoursesTasksLens } from "@/modules/courses/tasks";
import { useLadderTasksLens } from "@/modules/ladder/tasks";
import type { FunctionId, ModuleId, ModuleManifest } from "@/modules/types";
import {
  TimesheetTaskBody,
  TimesheetTaskPane,
} from "@/modules/work/components/TimesheetSlots";
import { WorkStatus } from "@/modules/work/components/WorkStatus";
import {
  WorkTopBarActions,
  WorkTopBarViews,
} from "@/modules/work/components/WorkTopBar";
import { useLiveFunctions } from "@/store/modules";

/**
 * What each module puts into the browser's side of the core. The core reads
 * this list and never imports a module's components itself; each slot only
 * draws while its module is on.
 */
export interface ClientContributions {
  /** Its "Go to" entry in ⌘K, for a module with a page. */
  command?: { icon: IconType; shortcut?: string };
  /** Top bar, beside the page name on its page: view switchers. */
  Views?: ComponentType;
  /** Top bar, right, on its page: things that change its data. */
  Actions?: ComponentType;
  /** Its Views carry a heading of their own (Ladder: the cycle), so below
   *  desktop width the bar drops the page name for room. */
  headingInViews?: boolean;
  /** Its settings, on its row in /modules. */
  Settings?: ComponentType;
  /** At most one count in the top bar's status strip, on every route. */
  Status?: ComponentType;
  /** What Focus offers before there's anything to rank. */
  FirstRun?: ComponentType;
  /** Focus's work column for a task from one of its sources, in place of
   *  the plain description. */
  TaskBody?: ComponentType<{ task: FocusQueueTask }>;
  /** More in Focus's context column for a task from one of its sources. */
  TaskContext?: ComponentType<{ task: FocusQueueTask }>;
  /** The task sheet's reading pane for a task from one of its sources. */
  TaskPane?: ComponentType<{ taskId: string }>;
  /**
   * What it adds to the Tasks page (columns, tabs, row labels, pinned rows).
   * A hook, so it's called on every render whatever's live: `live` says
   * whether its function is, and it hands back null when it isn't. See
   * components/tasks/lens.ts.
   */
  useTasksLens?: (live: boolean) => TasksLens | null;
}

export const CLIENT_MODULES: Record<ModuleId, ClientContributions> = {
  courses: {
    command: { icon: HiOutlineCollection, shortcut: "gl" },
    Views: CoursesTopBarViews,
    Actions: CoursesTopBarActions,
    Settings: CanvasLmsSettings,
    Status: CourseActivityStatus,
    FirstRun: ConnectCanvasOffer,
    TaskBody: CanvasTaskBody,
    TaskContext: CanvasTaskContext,
    TaskPane: CanvasTaskPane,
    useTasksLens: useCoursesTasksLens,
  },
  ladder: {
    command: { icon: HiOutlineFlag, shortcut: "gg" },
    Views: LadderTopBarViews,
    Actions: LadderTopBarActions,
    headingInViews: true,
    useTasksLens: useLadderTasksLens,
  },
  work: {
    command: { icon: HiOutlineBriefcase, shortcut: "gj" },
    Views: WorkTopBarViews,
    Actions: WorkTopBarActions,
    Status: WorkStatus,
    TaskBody: TimesheetTaskBody,
    TaskPane: TimesheetTaskPane,
  },
};

/** Plumbing every module keeps whatever's live: what names it, not what it does. */
const ALWAYS = new Set<keyof ClientContributions>(["command", "headingInViews"]);

/** Whether the function behind a module's client slot is live in this set. */
export function slotLive(
  module: ModuleId,
  slot: keyof ClientContributions,
  live: ReadonlySet<FunctionId> | null
): boolean {
  if (ALWAYS.has(slot)) return true;
  const fn = functionOfHook(module, slot);
  return live !== null && fn !== undefined && live.has(fn);
}

/**
 * A module's slot while the function behind it is live; undefined while it
 * isn't, or before anyone knows. The core draws a module's piece only
 * through this, so a function that's off draws nothing.
 */
export function useContribution<K extends keyof ClientContributions>(
  module: ModuleId,
  slot: K
): ClientContributions[K] | undefined {
  const live = useLiveFunctions();
  return useMemo(
    () => (slotLive(module, slot, live) ? CLIENT_MODULES[module][slot] : undefined),
    [module, slot, live]
  );
}

/**
 * The module that owns a task's source, with what it draws for that task.
 * Null for a task from the core (made by hand, a calendar). It doesn't wait
 * to learn which modules are on: a task from a module that's off never
 * reaches the browser (the server hides its source), and waiting would
 * print a Canvas task's raw HTML description for a moment.
 */
export function useTaskModule(
  source: string | null | undefined
): (ClientContributions & { manifest: ModuleManifest }) | null {
  const owner = moduleForSource(source);
  return owner ? { manifest: owner, ...CLIENT_MODULES[owner.id] } : null;
}
