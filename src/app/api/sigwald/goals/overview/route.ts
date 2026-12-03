import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { newDate } from "@/lib/date-utils";
import { ensureCurrentHex, hexForDate, hexLabel } from "@/lib/sigwald/hex";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { notClosedWhere } from "@/lib/sigwald/open-work";

import { moduleOffResponse } from "@/modules/api";

const LOG_SOURCE = "SigwaldGoalsOverviewAPI";

const COMPLETION_WINDOW_DAYS = 30;

/**
 * GET /api/sigwald/goals/overview
 *
 * Payload for the Goals page. The current hex (fixed two-month block) is
 * lazily provisioned so an active cycle always exists. Returns the hex (with
 * its Build stats and boss), the goal DAG for it (goals with parentGoalIds +
 * their linked tasks), and open tasks with no goal (graph tray).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }
    const off = await moduleOffResponse(auth.userId, "ladder");
    if (off) return off;

    const userId = auth.userId;
    const now = newDate();
    const windowStart = new Date(now);
    windowStart.setUTCDate(windowStart.getUTCDate() - COMPLETION_WINDOW_DAYS);

    const cycle = await ensureCurrentHex(prisma, userId);
    const hex = hexForDate(cycle.startDate);

    // Goals projected in from outside (an Obsidian vault, via the goals
    // projection API) carry an externalId and are overwritten on the next
    // sync, so the page shows them read-only. Hand-made goals stay editable.
    const [openTasks, goals, projectedGoals] = await Promise.all([
      prisma.task.findMany({
        where: { userId, ...notClosedWhere() },
        select: {
          id: true,
          title: true,
          dueDate: true,
          urgencyTier: true,
          goalLinks: { select: { goalId: true } },
        },
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }],
      }),
      prisma.goal.findMany({
        // A goal set aside keeps its history, but Tasks shows the ones in play.
        where: { userId, cycleId: cycle.id, status: { not: "dropped" } },
        // Manual order first (0 = top); pre-reorder ties put the ⚔ boss on top.
        orderBy: [
          { sortOrder: "asc" },
          { isBoss: "desc" },
          { importanceScore: "desc" },
          { createdAt: "asc" },
        ],
        select: {
          id: true,
          sortOrder: true,
          title: true,
          whyItMatters: true,
          definitionOfDone: true,
          status: true,
          importanceScore: true,
          develops: true,
          isBoss: true,
          targetDate: true,
          canvasAssignmentId: true,
          proofTaskId: true,
          parentLinks: { select: { parentId: true } },
          taskLinks: {
            where: {
              task: {
                OR: [notClosedWhere(), { completedAt: { gte: windowStart } }],
              },
            },
            select: {
              task: {
                select: {
                  id: true,
                  title: true,
                  status: true,
                  dueDate: true,
                  urgencyTier: true,
                },
              },
            },
          },
        },
      }),
      prisma.goal.count({
        where: { userId, cycleId: cycle.id, externalId: { not: null } },
      }),
    ]);
    const managedExternally = projectedGoals > 0;

    // A boss whose proof is a task is that task: the Tasks sheet shows them as
    // one row, so it needs the task's id (a Canvas item's, or the proof task).
    const assignmentIds = goals.flatMap((g) => (g.canvasAssignmentId ? [g.canvasAssignmentId] : []));
    const boundTasks = assignmentIds.length
      ? await prisma.task.findMany({
          where: { userId, source: "CANVAS", externalTaskId: { in: assignmentIds } },
          select: { id: true, externalTaskId: true },
        })
      : [];
    const taskIdByAssignment = new Map(boundTasks.map((t) => [t.externalTaskId, t.id]));

    const flatGoals = goals.map(({ parentLinks, taskLinks, canvasAssignmentId, proofTaskId, ...goal }) => ({
      ...goal,
      boundTaskId: canvasAssignmentId ? (taskIdByAssignment.get(canvasAssignmentId) ?? null) : proofTaskId,
      parentGoalIds: parentLinks.map((link) => link.parentId),
      tasks: taskLinks
        .map((link) => link.task)
        .sort((a, b) => {
          if (!a.dueDate) return b.dueDate ? 1 : 0;
          if (!b.dueDate) return -1;
          return a.dueDate.getTime() - b.dueDate.getTime();
        }),
    }));

    // The hex's boss: the active boss goal with the nearest target date
    // (undated bosses sort last) — same "next boss" rule as the ops HUD.
    const boss =
      flatGoals
        .filter((goal) => goal.isBoss && goal.status === "active")
        .sort((a, b) => {
          if (!a.targetDate) return b.targetDate ? 1 : 0;
          if (!b.targetDate) return -1;
          return a.targetDate.getTime() - b.targetDate.getTime();
        })[0] ?? null;

    return NextResponse.json({
      activeCycle: {
        id: cycle.id,
        theme: cycle.theme,
        focusStats: cycle.focusStats,
        startDate: cycle.startDate,
        endDate: cycle.endDate,
        hex: {
          year: hex.year,
          index: hex.index,
          label: hexLabel(hex),
        },
        boss: boss
          ? { id: boss.id, title: boss.title, targetDate: boss.targetDate }
          : null,
      },
      goals: flatGoals,
      managedExternally,
      unassignedTasks: openTasks
        .filter((task) => task.goalLinks.length === 0)
        .map(({ id, title, dueDate, urgencyTier }) => ({
          id,
          title,
          dueDate,
          urgencyTier,
        })),
    });
  } catch (error) {
    logger.error(
      "Sigwald goals overview failed",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to load goals overview" },
      { status: 500 }
    );
  }
}
