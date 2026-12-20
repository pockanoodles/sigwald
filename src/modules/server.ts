/**
 * What each module adds to the server's side of the core (server only: these
 * import Prisma). The core reads this list and never imports a module's
 * server code itself.
 */
import type { Prisma } from "@prisma/client";

import { classBriefing } from "@/lib/school/focus";
import { reconcileClassEvents } from "@/lib/school/schedule";
import type { Db, DbTransaction } from "@/lib/prisma";
import type { SearchGroup, SearchQuery } from "@/lib/search/types";
import type { AttentionGoal } from "@/lib/sigwald/attention";
import type { RankSignals } from "@/lib/sigwald/rank-stage1";

import {
  courseClaimKeys,
  courseClaimOptions,
  courseRankSignals,
  courseTaskFacts,
} from "@/modules/courses/facts";
import { liveCourseWhere } from "@/modules/courses/open-tasks";
import { courseProofItems } from "@/modules/courses/proof";
import { searchCourses } from "@/modules/courses/search";
import { syncCanvasIfDue } from "@/modules/courses/server";
import {
  goalAttention,
  goalRankSignals,
  goalTaskFacts,
} from "@/modules/ladder/facts";
import { searchGoals } from "@/modules/ladder/search";
import { linkChangedTasksToGoals } from "@/modules/ladder/server";
import { codeClaimKeys, codeClaimOptions } from "@/modules/ladder/code/facts";
import type { ClaimOption, ModuleId, ProofItem } from "@/modules/types";
import type { ClassBrief } from "@/types/focus-briefing";
import { restoreShiftEvents } from "@/modules/work/feed";
import { searchWork } from "@/modules/work/search";
import { reconcileTimesheets } from "@/modules/work/timesheet";

export interface ModuleJob {
  /** Names it in logs. */
  id: string;
  /** One person's pass. It runs every sync tick, so it must be cheap when there's nothing to do. */
  run: (userId: string) => Promise<unknown>;
}

/** A task the core is about to hand out, and what Focus made of it. */
export interface FactsRequest {
  id: string;
  /** Focus judged it DANGER, which earns the costlier facts (Courses: the grade if it's missed). */
  danger?: boolean;
}

/**
 * Fields a module adds to one task, spread onto it wherever the core hands
 * tasks out. The core never reads them; each module documents its own.
 */
export type TaskFacts = Record<string, unknown>;

export interface ServerContributions {
  /** Work the background sync loop runs for everyone who has the module on. */
  jobs?: ModuleJob[];
  /** Hears `tasksChanged` (src/modules/hooks.ts), on or off. */
  afterTasksChange?: (
    db: Db | DbTransaction,
    userId: string,
    taskIds?: string[]
  ) => Promise<void>;
  /** What it adds to tasks in the task list, the Focus queue and the briefing. Asked only while it's on. */
  taskFacts?: (
    db: Db,
    userId: string,
    tasks: FactsRequest[]
  ) => Promise<Map<string, TaskFacts>>;
  /**
   * What it tells Focus's ranking about tasks: a lift for work it doesn't own
   * (Ladder's goals), stakes for its own (Courses' points). Asked only while
   * it's on.
   */
  rankSignals?: (
    db: Db,
    userId: string,
    taskIds: string[]
  ) => Promise<Map<string, RankSignals>>;
  /** What it keeps that a boss can name as proof: these refs, or all. On or off. */
  proofItems?: (
    db: Db | DbTransaction,
    userId: string,
    refs?: string[]
  ) => Promise<ProofItem[]>;
  /** The claims it offers goals, for the goal form and to check a claim. On or off. */
  claimOptions?: (db: Db, userId: string) => Promise<ClaimOption[]>;
  /** Keys a goal can claim tasks by beyond source and project ("course:<id>"), on or off. */
  claimKeys?: (
    db: Db | DbTransaction,
    userId: string,
    taskIds: string[]
  ) => Promise<Map<string, string[]>>;
  /**
   * What the top bar's search finds among what it keeps: a group per kind of
   * thing, each hit linking to its page opened on it. Asked only while it's on.
   */
  search?: (db: Db, userId: string, q: SearchQuery) => Promise<SearchGroup[]>;
  /**
   * Which of its tasks still count as open work, beyond the core's own rules
   * (Courses: none of an ended course). Every list of open work applies it
   * while it's live.
   */
  openTaskWhere?: Prisma.TaskWhereInput;
  /**
   * The goals each task serves, for the attention list (Ladder's active
   * goals and their children). Asked only while it's on.
   */
  attentionGoals?: (
    db: Db,
    userId: string,
    taskIds: string[]
  ) => Promise<Map<string, AttentionGoal[]>>;
  /** What it adds to Focus's daily briefing (School: today's classes and the next one). */
  briefing?: (
    db: Db,
    userId: string,
    ctx: { now: Date; timeZone: string }
  ) => Promise<Partial<BriefingParts>>;
}

/** The parts of Focus's briefing a module fills. */
export interface BriefingParts {
  classesToday: ClassBrief[];
  nextClass: ClassBrief | null;
}

export const SERVER_MODULES: Record<ModuleId, ServerContributions> = {
  courses: {
    jobs: [
      { id: "courses.canvas-sync", run: syncCanvasIfDue },
      { id: "courses.classes", run: reconcileClassEvents },
    ],
    taskFacts: courseTaskFacts,
    rankSignals: courseRankSignals,
    claimKeys: courseClaimKeys,
    claimOptions: courseClaimOptions,
    proofItems: courseProofItems,
    search: searchCourses,
    openTaskWhere: liveCourseWhere,
    briefing: classBriefing,
  },
  ladder: {
    afterTasksChange: linkChangedTasksToGoals,
    // Code's days arrive through its import API (PUT /api/sigwald/code/days);
    // Stats adds what goals claim them by.
    claimKeys: codeClaimKeys,
    claimOptions: codeClaimOptions,
    taskFacts: goalTaskFacts,
    attentionGoals: goalAttention,
    rankSignals: goalRankSignals,
    search: searchGoals,
  },
  work: {
    jobs: [
      { id: "work.timesheets", run: reconcileTimesheets },
      { id: "work.calendar", run: restoreShiftEvents },
    ],
    search: searchWork,
  },
};
