import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { findForeignRef, foreignRefMessage } from "@/lib/auth/ownership";
import { logger } from "@/lib/logger";
import { ownedSourceRefusal } from "@/lib/owned-writes";
import { prisma } from "@/lib/prisma";
import {
  ChangeType,
  TaskChangeTracker,
} from "@/lib/task-sync/task-change-tracker";
import {
  applyStatusTransition,
  syncMappingId,
  trackTaskUpdate,
} from "@/lib/tasks/task-transition";
import { normalizeRecurrenceRule } from "@/lib/utils/normalize-recurrence-rules";
import { taskColumnsOnly } from "@/lib/utils/task-columns";

import { type Gate, loadGate } from "@/modules/gate";
import { moduleTaskFacts, tasksChanged } from "@/modules/hooks";

const LOG_SOURCE = "task-route";

/** What the modules this person has on add to one task (see GET /api/tasks). */
async function factsOf(gate: Gate, taskId: string) {
  const facts = await moduleTaskFacts(
    gate.db,
    gate.userId,
    [{ id: taskId }],
    gate.live
  );
  return facts.get(taskId);
}
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, {
      scope: "tasks:read",
    });
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    // Through the gate: a task an off function owns answers 404.
    const gate = await loadGate(userId);

    const { id } = await params;
    const task = await gate.db.task.findUnique({
      where: {
        id,
        // Ensure the task belongs to the current user
        userId,
      },
      include: {
        tags: true,
        project: true,
      },
    });

    if (!task) {
      return new NextResponse("Task not found", { status: 404 });
    }

    return NextResponse.json({ ...task, ...(await factsOf(gate, id)) });
  } catch (error) {
    logger.error(
      "Error fetching task:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, {
      scope: "tasks:write",
    });
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    // Through the gate: a task an off function owns answers 404.
    const gate = await loadGate(userId);

    const { id } = await params;
    logger.info(`Updating task ${id}`, { userId }, LOG_SOURCE);

    const task = await gate.db.task.findUnique({
      where: {
        id,
        // Ensure the task belongs to the current user
        userId,
      },
      include: {
        tags: true,
        goalLinks: true,
      },
    });

    if (!task) {
      logger.warn(`Task not found: ${id}`, { userId }, LOG_SOURCE);
      return new NextResponse("Task not found", { status: 404 });
    }

    const json = await request.json();
    logger.info(`Update payload for task ${id}`, { payload: json }, LOG_SOURCE);

    // Clients echo whole task objects back; strip everything prisma.update
    // can't take. goalLinks/tags/project are relations (links change via
    // `goalId` below), taskProviderId is an FK scalar that the checked
    // update input rejects once the nested `project` write is present, and
    // what's left keeps only Task's columns (`taskColumnsOnly`).
    const {
      tagIds,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      project,
      projectId,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      userId: _,
      goalId,
      // Echoed back with every whole-task save, so it only means something
      // when it differs from the row: false = back to Auto, true = pin.
      goalsPinned,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      goalLinks,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      taskProviderId,
      // parentTaskId is immutable after create (one-level, no reparent).
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      parentTaskId,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      parentTask,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      subtasks,
      ...body
    } = json;
    const updates = taskColumnsOnly(body);
    // A task's source says which module owns it, so nobody moves one into
    // or out of a module. Echoing the source it has is no change.
    const refused = ownedSourceRefusal(updates.source, task.source);
    if (refused) {
      return new NextResponse(refused, { status: 400 });
    }
    // Dropping and aiming go through the interaction log
    // (lib/sigwald/focus-interaction.ts), so a whole-task echo never changes
    // them. A new due date replaces an aim set after the old one slipped.
    delete updates.droppedAt;
    delete updates.aimBy;
    if (
      "dueDate" in updates &&
      (updates.dueDate ? new Date(updates.dueDate).getTime() : null) !==
        (task.dueDate ? task.dueDate.getTime() : null)
    ) {
      updates.aimBy = null;
    }

    const foreign = await findForeignRef(userId, { projectId, tagIds, goalId });
    if (foreign) {
      return new NextResponse(foreignRefMessage(foreign), { status: 404 });
    }

    // Done and reopen go through the one transition service (completedAt,
    // recurrence rollover).
    try {
      await applyStatusTransition(gate.db, userId, task, updates);
    } catch (error) {
      logger.error(
        "Error handling task completion:",
        { error: error instanceof Error ? error.message : String(error) },
        LOG_SOURCE
      );
      return new NextResponse("Error handling task completion", {
        status: 500,
      });
    }

    // Normalize recurrence rule if it exists in updates
    if (updates.recurrenceRule) {
      updates.recurrenceRule = normalizeRecurrenceRule(updates.recurrenceRule);
    }

    const mappingId = await syncMappingId(prisma, projectId || task.projectId);

    // Save the old task for change tracking
    const oldTask = { ...task };

    const updatedTask = await gate.db.task.update({
      where: {
        id: id,
        // Ensure the task belongs to the current user
        userId,
      },
      data: {
        ...updates,
        ...(tagIds && {
          tags: {
            set: [], // First disconnect all tags
            connect: tagIds.map((id: string) => ({ id })), // Then connect new ones
          },
        }),
        project:
          projectId === null
            ? { disconnect: true }
            : projectId
              ? { connect: { id: projectId } }
              : undefined,
      },
      include: {
        tags: true,
        project: true,
      },
    });

    // Legacy single-goal setter: `goalId` in the payload replaces the task's
    // goal links wholesale (null clears them) and pins the task, so the vault's
    // goal rules stop refiling it. Multi-link callers use /api/sigwald/task-links.
    // The task modal echoes the goal it showed on every save, so a goalId the
    // task already has is not a choice — unless the caller also asks to pin
    // (the Goal column choosing the goal the rules already gave it).
    const goalChosen =
      goalId !== undefined &&
      ((goalsPinned === true && !task.goalsPinned) ||
        (goalId === null
          ? task.goalLinks.length > 0
          : !task.goalLinks.some((link) => link.goalId === goalId)));
    if (goalsPinned === false && task.goalsPinned) {
      // Back to automatic: the rules decide the links again.
      await gate.db.$transaction(async (tx) => {
        await tx.task.update({ where: { id }, data: { goalsPinned: false } });
        await tasksChanged(tx, userId, [id]);
      });
    } else if (goalChosen) {
      await gate.db.$transaction(async (tx) => {
        await tx.taskGoalLink.deleteMany({ where: { taskId: id } });
        if (goalId !== null) {
          await tx.taskGoalLink.create({ data: { taskId: id, goalId } });
        }
        await tx.task.update({ where: { id }, data: { goalsPinned: true } });
      });
    }

    await trackTaskUpdate(userId, oldTask, updatedTask, mappingId);
    // Done or reopened: the modules keep their data in step, as from Focus.
    if (updates.completedAt !== undefined) {
      await tasksChanged(prisma, userId, [id]);
    }

    // The store swaps this in for its copy, so it carries the links as they
    // stand after the goal write — without them every edit blanked the goal.
    const goalLinksNow = await prisma.taskGoalLink.findMany({
      where: { taskId: id },
      select: { goalId: true },
    });
    const goalsPinnedNow = goalChosen || (task.goalsPinned && goalsPinned !== false);
    return NextResponse.json({
      ...updatedTask,
      ...(await factsOf(gate, id)),
      goalLinks: goalLinksNow,
      goalsPinned: goalsPinnedNow,
    });
  } catch (error) {
    logger.error(
      "Error updating task:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    // Through the gate: a task an off function owns answers 404.
    const gate = await loadGate(userId);

    const { id } = await params;
    const task = await gate.db.task.findUnique({
      where: {
        id,
        // Ensure the task belongs to the current user
        userId,
      },
      include: {
        project: true,
      },
    });

    if (!task) {
      return new NextResponse("Task not found", { status: 404 });
    }

    // Check if the task belongs to a mapped project
    let mappingId = null;
    if (task.projectId) {
      const mapping = await prisma.taskListMapping.findFirst({
        where: {
          projectId: task.projectId,
        },
      });
      if (mapping) {
        mappingId = mapping.id;
      }
    }

    // Track the deletion for sync purposes if the task was in a mapped project
    // and had an external ID BEFORE actually deleting the task
    if (mappingId && task.externalTaskId && task.source) {
      const changeTracker = new TaskChangeTracker();
      await changeTracker.trackChange(
        id,
        "DELETE" as ChangeType,
        userId,
        {
          externalTaskId: task.externalTaskId,
          source: task.source,
          externalListId: task.externalListId,
          projectId: task.projectId,
          title: task.title,
        },
        undefined, // providerId will be set during sync
        mappingId
      );

      logger.info(
        `Tracked DELETE change for task ${id} in mapping ${mappingId}`,
        {
          taskId: id,
          mappingId,
          externalTaskId: task.externalTaskId,
          title: task.title,
        },
        LOG_SOURCE
      );
    }

    // Now delete the task AFTER tracking the change
    await gate.db.task.delete({
      where: {
        id,
        // Ensure the task belongs to the current user
        userId,
      },
    });

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logger.error(
      "Error deleting task:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
