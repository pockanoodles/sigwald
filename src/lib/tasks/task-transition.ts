/**
 * The one place a task becomes done or is reopened. The task list's PUT, the
 * Focus interaction (and so the SDK and MCP, which call it), the Canvas sync,
 * goal plans, School's corrections and Work's timesheets all go through here,
 * so the recurrence rollover, the outbound-sync change record and the
 * modules' hooks happen whichever surface acted.
 *
 * The rule: a write that changes an existing task's status calls
 * `transitionTask` (or `applyStatusTransition` on a row it is about to write).
 * Creating a task that is already done (a Code day, a finished plan item) is
 * not a transition and may set the status directly. A Code day re-sent by
 * its import stays done, so its update isn't one either.
 *
 * One exception: the inbound task sync (lib/task-sync/task-sync-manager.ts)
 * writes the status a provider (Google Tasks, Outlook) reports. The provider
 * owns that change, and recording it here as an outbound UPDATE would send it
 * straight back.
 */
import { Task } from "@prisma/client";
import { RRule } from "rrule";

import { newDate } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  ChangeType,
  TaskChangeTracker,
} from "@/lib/task-sync/task-change-tracker";
import { normalizeRecurrenceRule } from "@/lib/utils/normalize-recurrence-rules";

import { tasksChanged } from "@/modules/hooks";

import { TaskStatus } from "@/types/task";

const LOG_SOURCE = "task-transition";

type Db = Pick<typeof prisma, "task" | "taskListMapping">;

export type TransitioningTask = Task & {
  tags: { id: string }[];
  goalLinks: { goalId: string }[];
};

/**
 * Fold a status change into `updates` (the columns about to be written).
 * Completing stamps completedAt; completing a recurring task also files the
 * finished occurrence as its own task and moves this one to the next due
 * date; leaving "completed" clears completedAt. Throws if the rollover fails.
 */
export async function applyStatusTransition(
  db: Pick<typeof prisma, "task">,
  userId: string,
  task: TransitioningTask,
  updates: Record<string, unknown>,
  now: Date = newDate()
): Promise<void> {
  const completing =
    updates.status === TaskStatus.COMPLETED &&
    task.status !== TaskStatus.COMPLETED;
  const reopening =
    task.status === TaskStatus.COMPLETED &&
    typeof updates.status === "string" &&
    updates.status !== TaskStatus.COMPLETED;

  if (reopening) {
    updates.completedAt = null;
    return;
  }
  if (completing) updates.completedAt = now;

  if (
    !(
      task.isRecurring &&
      updates.status === TaskStatus.COMPLETED &&
      task.recurrenceRule
    )
  ) {
    return;
  }

  const rrule = RRule.fromString(normalizeRecurrenceRule(task.recurrenceRule)!);

  // For tasks, we only care about the date part
  const baseDate = newDate(task.dueDate || newDate());
  baseDate.setUTCHours(0, 0, 0, 0);

  // One day on, so the search finds the next occurrence and not this one
  const searchDate = newDate(baseDate);
  searchDate.setDate(searchDate.getDate() + 1);

  const nextOccurrence = rrule.after(searchDate);
  if (!nextOccurrence) return;
  nextOccurrence.setUTCHours(0, 0, 0, 0);

  let nextStartDate: Date | undefined = undefined;
  if (task.startDate && task.dueDate) {
    const startToDueDelta = Math.round(
      (task.dueDate.getTime() - task.startDate.getTime()) /
        (1000 * 60 * 60 * 24)
    );
    nextStartDate = new Date(nextOccurrence);
    nextStartDate.setDate(nextStartDate.getDate() - startToDueDelta);

    logger.info(
      "Calculated new start date for recurring task",
      {
        taskId: task.id,
        originalStartDate: task.startDate.toISOString(),
        originalDueDate: task.dueDate.toISOString(),
        deltaInDays: startToDueDelta,
        newDueDate: nextOccurrence.toISOString(),
        newStartDate: nextStartDate.toISOString(),
      },
      LOG_SOURCE
    );
  }

  // The finished occurrence, as a separate completed task
  await db.task.create({
    data: {
      title: task.title,
      description: task.description,
      status: TaskStatus.COMPLETED,
      dueDate: baseDate,
      startDate: task.startDate,
      duration: task.duration,
      priority: task.priority,
      energyLevel: task.energyLevel,
      preferredTime: task.preferredTime,
      projectId: task.projectId,
      goalLinks: {
        create: task.goalLinks.map((link) => ({ goalId: link.goalId })),
      },
      isRecurring: false,
      completedAt: newDate(),
      userId,
      tags: { connect: task.tags.map((tag) => ({ id: tag.id })) },
    },
  });

  // This task stays open, due at the next occurrence
  updates.dueDate = nextOccurrence;
  updates.startDate = nextStartDate;
  updates.status = TaskStatus.TODO;
  updates.lastCompletedDate = now;
  // What the person set for the finished occurrence doesn't carry to the
  // next one: an aim (after it slipped) or a postpone would rank and hide the
  // new occurrence against the old one's dates.
  updates.aimBy = null;
  updates.postponedUntil = null;
}

/** The mapped list this task syncs through, if its project has one. */
export async function syncMappingId(
  db: Pick<typeof prisma, "taskListMapping">,
  projectId: string | null | undefined
): Promise<string | null> {
  if (!projectId) return null;
  const mapping = await db.taskListMapping.findFirst({ where: { projectId } });
  return mapping?.id ?? null;
}

/** Record an UPDATE for the outbound sync, when the task is in a mapped list. */
export async function trackTaskUpdate(
  userId: string,
  oldTask: Partial<Task> & { id: string },
  updatedTask: Partial<Task>,
  mappingId: string | null
): Promise<void> {
  if (!mappingId) return;
  const tracker = new TaskChangeTracker();
  const changes = tracker.compareTaskObjects(oldTask, updatedTask);
  await tracker.trackChange(
    oldTask.id,
    "UPDATE" as ChangeType,
    userId,
    changes,
    undefined, // providerId is set during sync
    mappingId
  );
  logger.info(
    `Tracked UPDATE change for task ${oldTask.id} in mapping ${mappingId}`,
    { taskId: oldTask.id, mappingId, changes: Object.keys(changes) },
    LOG_SOURCE
  );
}

export interface Transitioned {
  userId: string;
  before: Task;
  after: Task;
  mappingId: string | null;
}

/**
 * Complete or reopen one task with `db` (a transaction is fine). Writes the
 * row and any rollover; call `afterTransition` once it has committed.
 */
export interface TransitionOptions {
  /** When it was really done, if not now (Canvas: when it was handed in). */
  completedAt?: Date;
  /** Other columns the same write sets (Work: the timesheet's syncStatus). */
  extra?: Record<string, unknown>;
}

export async function transitionTask(
  db: Db & Pick<typeof prisma, "task">,
  userId: string,
  taskId: string,
  to: "completed" | "reopened",
  now: Date = newDate(),
  options: TransitionOptions = {}
): Promise<Transitioned | null> {
  const before = await db.task.findUnique({
    where: { id: taskId, userId },
    include: { tags: true, goalLinks: true },
  });
  if (!before) return null;
  const updates: Record<string, unknown> = {
    ...options.extra,
    status: to === "completed" ? TaskStatus.COMPLETED : TaskStatus.TODO,
  };
  await applyStatusTransition(db, userId, before, updates, now);
  // A recurring task rolled over is open again; its stamp stays as set.
  if (options.completedAt && updates.status === TaskStatus.COMPLETED) {
    updates.completedAt = options.completedAt;
  }
  const after = await db.task.update({
    where: { id: taskId, userId },
    data: updates,
  });
  return {
    userId,
    before,
    after,
    mappingId: await syncMappingId(db, after.projectId),
  };
}

/** Several tasks one way, in order, with `db` (a transaction is fine). A
 *  task that isn't there (or isn't the user's) is skipped. */
export async function transitionTasks(
  db: Db & Pick<typeof prisma, "task">,
  userId: string,
  taskIds: readonly string[],
  to: "completed" | "reopened",
  now: Date = newDate(),
  options: TransitionOptions = {}
): Promise<Transitioned[]> {
  const done: Transitioned[] = [];
  for (const id of taskIds) {
    const t = await transitionTask(db, userId, id, to, now, options);
    if (t) done.push(t);
  }
  return done;
}

/** Outbound-sync tracking and module hooks, after the write has committed. */
export async function afterTransition(t: Transitioned): Promise<void> {
  await afterTransitions([t]);
}

/** `afterTransition` for a batch: one hooks pass per user, not one per task. */
export async function afterTransitions(
  list: readonly Transitioned[]
): Promise<void> {
  if (list.length === 0) return;
  for (const t of list) {
    await trackTaskUpdate(t.userId, t.before, t.after, t.mappingId);
  }
  const byUser = new Map<string, string[]>();
  for (const t of list) {
    byUser.set(t.userId, [...(byUser.get(t.userId) ?? []), t.after.id]);
  }
  for (const [userId, ids] of byUser) {
    await tasksChanged(prisma, userId, ids);
  }
}
