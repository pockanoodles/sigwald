// `import type`, deliberately: `ChangeType` is a pure type alias, but the
// module it lives in imports Prisma. Value syntax makes that a real edge in
// the bundle graph for every client component that touches a task type.
import type { ChangeType } from "@/lib/task-sync/task-change-tracker";

import { Project } from "./project";

export enum TaskStatus {
  TODO = "todo",
  IN_PROGRESS = "in_progress",
  COMPLETED = "completed",
}

export enum EnergyLevel {
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
}

export enum Priority {
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
  NONE = "none",
}

export enum TimePreference {
  MORNING = "morning",
  AFTERNOON = "afternoon",
  EVENING = "evening",
}

export interface Tag {
  id: string;
  name: string;
  color?: string;
}

/** The course grade now and if one piece of work is missed (Courses). */
export interface GradeProjection {
  currentGrade: number;
  gradeIfMissed: number;
  letterCurrent: string;
  letterIfMissed: string;
}

/**
 * What the Courses module adds to its own tasks wherever the core hands them
 * out (src/modules/courses/facts.ts). Absent on every other task.
 */
export interface CourseTaskFacts {
  /** Canvas's id for the course. */
  courseId?: string | null;
  courseName?: string | null;
  /** The course as dense rows name it: its code (SCHM2301). */
  courseLabel?: string | null;
  /** Canvas's word on the submission: unsubmitted | missing | missed | submitted | pending_review | graded | excused. */
  submissionStatus?: string | null;
  /** Where Sigwald overrides Canvas for it, each with what Canvas said; null when Canvas stands. */
  corrections?:
    | {
        id: string;
        field: string;
        canvas: string | null;
        value: string | null;
        reason: string;
      }[]
    | null;
  /** Roughly how much of the course grade it's worth, 0–100, to one decimal. */
  gradeWeightPercent?: number | null;
  /** Only on work Focus judged DANGER. */
  gradeProjection?: GradeProjection | null;
  /** Course materials linked to it; `cited` are linked from its instructions. */
  materialCount?: { total: number; cited: number } | null;
}

export interface Task extends CourseTaskFacts {
  id: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  dueDate?: Date | null;
  startDate?: Date | null;
  duration?: number | null;
  priority?: Priority | null;
  energyLevel?: EnergyLevel | null;
  preferredTime?: TimePreference | null;
  tags: Tag[];
  projectId?: string | null;
  project?: Project | null;
  createdAt: Date;
  updatedAt: Date;
  recurrenceRule?: string | null;
  lastCompletedDate?: Date | null;
  completedAt?: Date | null;
  isRecurring: boolean;
  // Auto-scheduling fields
  isAutoScheduled: boolean;
  scheduledStart?: Date | null;
  scheduledEnd?: Date | null;
  scheduleScore?: number | null;
  lastScheduled?: Date | null;
  scheduleLocked: boolean;
  postponedUntil?: Date | null;
  // External sync fields
  externalTaskId?: string | null;
  source?: string | null;
  externalListId?: string | null;
  lastSyncedAt?: Date | null;

  // Sigwald: what Focus ranks by (set by the module that owns the task)
  lockAt?: Date | null;
  unlockAt?: Date | null;
  /** How much this task matters, 0–1; null when no module says. */
  impact?: number | null;
  /** When its source closed it without it being done (Canvas: missed). */
  closedAt?: Date | null;
  /** When the person dropped it: let it go without doing it. */
  droppedAt?: Date | null;
  /** When the person now means to have it done, after it slipped past its due. */
  aimBy?: Date | null;
  skipCount?: number;
  lastSkippedAt?: Date | null;
  externalUrl?: string | null;
  category?: string | null;
  /** Sigwald v3: goal links (many-to-many); a task can serve several goals */
  goalLinks?: { goalId: string }[];
  /** Goal picked by hand; false = filed by the vault's goal rules. */
  goalsPinned?: boolean;
  /**
   * One-level parent. Null/undefined = top-level inventory item. Children
   * stay out of Focus and auto-schedule.
   */
  parentTaskId?: string | null;
  /** Sibling order under a parent. Null on top-level tasks. */
  order?: number | null;
  skipSync?: boolean;
}

/** Query modes on `/tasks`. Slices the inventory by due date; not Focus. */
export type TaskListMode = "all" | "today" | "upcoming" | "someday";

export interface NewTask
  extends Omit<
    Task,
    "id" | "createdAt" | "updatedAt" | "tags" | "project" | "goalLinks"
  > {
  tagIds?: string[];
  /** Single-goal setter; the API turns it into a TaskGoalLink (null clears links) */
  goalId?: string | null;
  isAutoScheduled: boolean;
  scheduleLocked: boolean;
}

export interface UpdateTask
  extends Partial<
    Omit<Task, "id" | "createdAt" | "updatedAt" | "tags" | "project">
  > {
  tagIds?: string[];
  /** Single-goal setter; the API turns it into a TaskGoalLink (null clears links) */
  goalId?: string | null;
}

export type NewTag = Omit<Tag, "id">;

export interface TaskFilters {
  status?: TaskStatus[];
  tagIds?: string[];
  dateRange?: {
    start: Date;
    end: Date;
  };
  startDate?: Date | null;
  hideUpcomingTasks?: boolean;
  priority?: Priority[];
  energyLevel?: EnergyLevel[];
  timePreference?: TimePreference[];
  search?: string;
  projectId?: string;
}

/**
 * Task with its related entities
 */
export interface TaskWithRelations extends Task {
  tags: Tag[];
  project: Project | null;
}

export interface TaskChange {
  id: string;
  taskId: string;
  changeType: ChangeType;
  changeData: Record<string, unknown>;
}
