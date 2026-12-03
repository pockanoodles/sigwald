import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { dayIn, newDate, startOfDayIn } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { type AttentionGoal, computeAttention } from "@/lib/sigwald/attention";
import { aimedDue, dueBy } from "@/lib/sigwald/due";
import { openWorkWhere } from "@/lib/sigwald/open-work";
import { userTimeZone } from "@/lib/user-time-zone";

import { moduleView } from "@/modules/state";

const LOG_SOURCE = "SigwaldFocusAttentionAPI";

type GoalRow = {
  title: string;
  externalId: string | null;
  isBoss: boolean;
  targetDate: Date | null;
};

function toAttentionGoal(
  goal: GoalRow & { childLinks: Array<{ child: GoalRow }> }
): AttentionGoal {
  return {
    title: goal.title,
    externalId: goal.externalId,
    isBoss: goal.isBoss,
    targetDate: goal.targetDate,
    children: goal.childLinks.map(({ child }) => ({ ...child, children: [] })),
  };
}

/**
 * GET /api/sigwald/focus/attention
 *
 * Open top-level tasks the Focus ranker can't surface on its own: ones that
 * slipped past their due before today began and wait to be settled (oldest
 * first; no days-late count, on purpose) and goal-linked ones with no due
 * date (nearest goal horizon first). Same candidate pool as the focus queue
 * (`openWorkWhere`): not done, closed or dropped, not a subtask, not
 * postponed, already unlocked. Feeds the ops morning brief.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, {
      scope: "tasks:read",
    });
    if ("response" in auth) {
      return auth.response;
    }

    const now = newDate();
    const [modules, timeZone] = await Promise.all([
      moduleView(auth.userId),
      userTimeZone(prisma, auth.userId),
    ]);
    const goalFields = {
      title: true,
      externalId: true,
      isBoss: true,
      targetDate: true,
    } as const;

    const rows = await prisma.task.findMany({
      where: openWorkWhere(auth.userId, now, modules.hidden),
      select: {
        id: true,
        title: true,
        source: true,
        dueDate: true,
        aimBy: true,
        goalLinks: {
          where: { goal: { status: "active" } },
          select: {
            goal: {
              select: {
                ...goalFields,
                childLinks: { select: { child: { select: goalFields } } },
              },
            },
          },
        },
      },
    });

    const result = computeAttention(
      rows.map((r) => {
        // A date with no time is due by the end of its day; a task kept
        // after it slipped is due by the day aimed at.
        return {
          id: r.id,
          title: r.title,
          dueDate: aimedDue(
            r.dueDate && dueBy(r.dueDate, r.source, timeZone),
            r.aimBy
          ),
          // With Ladder off, the attention list doesn't speak of goals.
          goals: modules.isOn("ladder")
            ? r.goalLinks.map((l) => toAttentionGoal(l.goal))
            : [],
        };
      }),
      now,
      startOfDayIn(dayIn(now, timeZone), timeZone)
    );

    return NextResponse.json(result);
  } catch (error) {
    logger.error(
      "Sigwald focus attention failed",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to load attention list" },
      { status: 500 }
    );
  }
}
