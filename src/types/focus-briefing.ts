/**
 * GET /api/sigwald/focus/briefing response (docs/focus-mode.md §1.2). Each task
 * carries the facts its module adds (Courses: course, grade share, and in
 * danger the grade if it's missed).
 */

import type { CourseTaskFacts } from "@/types/task";

export interface RankedTaskBrief extends CourseTaskFacts {
  id: string;
  title: string;
  category: string;
  dueAt: string | null;
  countdownHuman: string | null;
  estimatedDuration: number;
  urgencyTier: "DANGER" | "HIGH" | "NORMAL" | "LOW" | "NONE" | "SLIPPED";
  baseScore: number;
}

export interface DangerTaskBrief extends CourseTaskFacts {
  id: string;
  title: string;
  dueAt: string;
  countdownHuman: string;
  skipCount: number;
}

/**
 * A task whose due (or the day the person aimed at instead) passed before
 * today began. Focus asks once what to do with it: done, this week, or drop.
 */
export interface SlippedTaskBrief {
  id: string;
  title: string;
  /** The due it slipped past, or the day it was aimed at. */
  dueAt: string;
  /** Whether it can be dropped (not a task its module plans again). */
  canDrop: boolean;
}

export interface BriefingData {
  date: string;
  tasksDueToday: number;
  tasksDueThisWeek: number;
  dangerZoneTasks: DangerTaskBrief[];
  /** In rank order, so the ones that matter most are asked about first. */
  slippedTasks: SlippedTaskBrief[];
  totalPendingTasks: number;
  freeHoursToday: number | null;
  nextEvent: { title: string; startsIn: string } | null;
  topTasks: RankedTaskBrief[];
  tasksCompletedToday: number;
  tasksCompletedThisWeek: number;
  avgTasksPerDay: number;
}
