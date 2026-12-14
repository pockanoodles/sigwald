/**
 * Shared handler for POST /api/sigwald/focus/interaction and /interact (docs/focus-mode.md §2.7).
 *
 * What a person did with a task, logged and applied in one transaction:
 * COMPLETED finishes it; SKIPPED is Focus's Delay: it rests it four hours,
 * or until tomorrow's work start when that would pass today's work hours
 * (`delayUntil`); SURFACED counts a showing;
 * DROPPED lets it go without doing it (it leaves every list and earns
 * nothing); RESTORED undoes a drop; KEPT answers a task that slipped past its
 * due with "this week", aiming it at the end of the seventh day from today.
 */
import { NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { authenticateRequest } from "@/lib/auth/api-auth";
import {
  dayIn,
  endOfDayIn,
  newDate,
  shiftDay,
  startOfDay,
} from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { delayUntil } from "@/lib/sigwald/delay";
import { aimedDue, dueBy } from "@/lib/sigwald/due";
import { buildFocusInteractionContext } from "@/lib/sigwald/focus-context";
import { TASK_ACTIONS } from "@/lib/sigwald/task-actions";
import {
  type Transitioned,
  afterTransition,
  transitionTask,
} from "@/lib/tasks/task-transition";
import { userTimeZone } from "@/lib/user-time-zone";

import { canDrop } from "@/modules";
import { loadGate } from "@/modules/gate";

const bodySchema = z.object({
  taskId: z.string().min(1),
  action: z.enum(TASK_ACTIONS),
  sessionId: z.string().min(1),
  clientTimezone: z.string().optional(),
  context: z.record(z.string(), z.any()).optional(),
});

export async function handleSigwaldFocusInteraction(
  request: NextRequest,
  logSource: string
): Promise<NextResponse> {
  const auth = await authenticateRequest(request, logSource, {
    scope: "tasks:write",
  });
  if ("response" in auth) {
    return auth.response as NextResponse;
  }

  const userId = auth.userId;
    const gate = await loadGate(userId);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { taskId, action, sessionId, clientTimezone, context } = parsed.data;
  const now = newDate();

  const task = await gate.db.task.findFirst({
    where: { id: taskId, userId },
  });

  if (!task) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }
  if (action === "DROPPED" && !canDrop(task.source)) {
    return NextResponse.json(
      {
        error: "not_droppable",
        message:
          "Its module plans it again on its own schedule, so it can't be dropped. Delay it instead.",
      },
      { status: 409 }
    );
  }
  if (
    (action === "DROPPED" || action === "KEPT") &&
    task.status === "completed"
  ) {
    return NextResponse.json(
      { error: "already_done", message: "It's already done." },
      { status: 409 }
    );
  }
  const aimBy =
    action === "KEPT"
      ? await (async () => {
          const timeZone = await userTimeZone(prisma, userId);
          return endOfDayIn(shiftDay(dayIn(now, timeZone), 6), timeZone);
        })()
      : null;

  const postponeTo =
    action === "SKIPPED"
      ? await (async () => {
          const [timeZone, hours] = await Promise.all([
            userTimeZone(prisma, userId),
            prisma.autoScheduleSettings.findUnique({
              where: { userId },
              select: { workHourStart: true, workHourEnd: true },
            }),
          ]);
          return delayUntil(
            now,
            timeZone,
            hours?.workHourStart ?? 9,
            hours?.workHourEnd ?? 17,
            {
              // The due as ranking reads it: a date-only due counts to the
              // end of its day, and a slipped task's "this week" aim wins.
              dueDate: aimedDue(
                task.dueDate
                  ? dueBy(task.dueDate, task.source, timeZone)
                  : null,
                task.aimBy
              ),
              duration: task.duration,
            }
          );
        })()
      : null;

  const tasksCompletedToday = await gate.db.task.count({
    where: {
      userId,
      status: "completed",
      completedAt: {
        gte: startOfDay(now),
      },
    },
  });

  const baseCtx = buildFocusInteractionContext({
    now,
    tasksCompletedToday,
    clientTimezone,
  });

  const mergedCtx = {
    ...baseCtx,
    ...(context ?? {}),
  };

  let interactionId: string | undefined;
  let transitioned: Transitioned | null = null;

  try {
    await gate.db.$transaction(async (tx) => {
      const created = await tx.taskInteraction.create({
        data: {
          taskId,
          action,
          sessionId,
          contextJson: JSON.parse(JSON.stringify(mergedCtx)) as object,
        },
      });
      interactionId = created.id;

      if (action === "COMPLETED") {
        // The one transition service: rollover, sync record and hooks.
        transitioned = await transitionTask(
          tx,
          userId,
          taskId,
          "completed",
          now
        );
      } else if (action === "DROPPED") {
        // Off the calendar too: a slot held for it would hold nothing.
        await tx.task.update({
          where: { id: taskId, userId },
          data: {
            droppedAt: now,
            scheduledStart: null,
            scheduledEnd: null,
            scheduleLocked: false,
          },
        });
      } else if (action === "RESTORED") {
        await tx.task.update({
          where: { id: taskId, userId },
          data: { droppedAt: null },
        });
      } else if (action === "KEPT") {
        await tx.task.update({
          where: { id: taskId, userId },
          data: { aimBy },
        });
      } else if (action === "SKIPPED") {
        await tx.task.update({
          where: { id: taskId, userId },
          data: {
            skipCount: { increment: 1 },
            lastSkippedAt: now,
            ...(postponeTo ? { postponedUntil: postponeTo } : {}),
          },
        });
      }

      if (action === "SURFACED") {
        await tx.task.update({
          where: { id: taskId, userId },
          data: { timesSurfaced: { increment: 1 } },
        });
      }
    });
  } catch (error) {
    logger.error(
      "Sigwald focus interaction transaction failed",
      { error: error instanceof Error ? error.message : "Unknown error" },
      logSource
    );
    return NextResponse.json(
      { error: "Failed to record interaction" },
      { status: 500 }
    );
  }

  if (transitioned) {
    try {
      await afterTransition(transitioned);
    } catch (error) {
      logger.error(
        "Sigwald focus interaction follow-up failed",
        { error: error instanceof Error ? error.message : "Unknown error" },
        logSource
      );
    }
  }

  return NextResponse.json({ ok: true, interactionId });
}
