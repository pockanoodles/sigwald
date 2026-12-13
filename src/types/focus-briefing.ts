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

/** A class from the school schedule, its times already in the person's zone. */
export interface ClassBrief {
  title: string;
  location: string | null;
  start: string;
  end: string;
  /** "10:30–11:35 AM" */
  time: string;
  /** "in 40m", "now", or a day and time when it isn't today. */
  when: string;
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
  /** Today's classes, soonest first, including ones already over. */
  classesToday: ClassBrief[];
  /** The next class that hasn't ended: the one in progress, or the next to start. */
  nextClass: ClassBrief | null;
  topTasks: RankedTaskBrief[];
  tasksCompletedToday: number;
  tasksCompletedThisWeek: number;
  avgTasksPerDay: number;
}
