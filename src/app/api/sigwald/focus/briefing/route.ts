import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import {
  getBriefingCalendarHints,
  getBriefingProgressStats,
} from "@/lib/sigwald/briefing-extras";
import { buildFocusQueueCore } from "@/lib/sigwald/focus-queue-core";
import { humanCountdown } from "@/lib/sigwald/human-countdown";
import { isDangerResolved } from "@/lib/sigwald/rank-stage1";
import { formatInTimeZone, newDate } from "@/lib/date-utils";
import { logger } from "@/lib/logger";

import { canDrop } from "@/modules";
import { loadGate } from "@/modules/gate";
import { moduleBriefing } from "@/modules/hooks";

const LOG_SOURCE = "SigwaldFocusBriefingAPI";

/**
 * GET /api/sigwald/focus/briefing — daily briefing payload (docs/focus-mode.md §1.2).
 * Each task in it carries what the modules add (Courses: its course, its
 * share of the grade and, in danger, the grade if it's missed).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;
    const now = newDate();

    // Due dates in the core are the moments tasks are due by (lib/sigwald/due.ts),
    // read in the person's zone.
    const gate = await loadGate(userId);
    const core = await buildFocusQueueCore(gate);
    const timeZone = core.timeZone;

    const tasksDueToday = core.filtered.filter((t) => {
      if (!t.dueDate) {
        return false;
      }
      const d = new Date(t.dueDate);
      return formatInTimeZone(d, timeZone, "yyyy-MM-dd") === formatInTimeZone(now, timeZone, "yyyy-MM-dd");
    }).length;

    const tasksDueThisWeek = core.filtered.filter((t) => {
      if (!t.dueDate) {
        return false;
      }
      const d = new Date(t.dueDate);
      const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      return d >= now && d <= weekEnd;
    }).length;

    const dangerMinimal = core.filtered.filter((t) =>
      isDangerResolved(t, now)
    );

    const rowById = new Map(core.rows.map((r) => [r.id, r]));

    const dangerZoneTasks = dangerMinimal.flatMap((dm) => {
      const row = rowById.get(dm.id);
      if (!row) {
        return [];
      }
      const due = dm.dueDate ? new Date(dm.dueDate) : now;
      return [
        {
          id: row.id,
          title: row.title,
          dueAt: due.toISOString(),
          countdownHuman: humanCountdown(due, now, timeZone),
          skipCount: row.skipCount,
          ...core.facts.get(row.id),
        },
      ];
    });

    const slippedTasks = core.inventory.flatMap((t) => {
      const row = rowById.get(t.id);
      if (!t.slipped || !row || !t.dueDate) {
        return [];
      }
      return [
        {
          id: row.id,
          title: row.title,
          dueAt: new Date(t.dueDate).toISOString(),
          canDrop: canDrop(row.source),
        },
      ];
    });

    const topTasks = core.ordered.slice(0, 5).flatMap((t) => {
      const row = rowById.get(t.id);
      const m = core.meta.get(t.id);
      if (!row || !m) {
        return [];
      }
      const due = t.dueDate ? new Date(t.dueDate) : null;
      return [
        {
          id: row.id,
          title: row.title,
          category: row.category ?? "PERSONAL",
          dueAt: due?.toISOString() ?? null,
          countdownHuman: due ? humanCountdown(due, now, timeZone) : null,
          estimatedDuration: row.duration ?? 30,
          urgencyTier: m.urgencyTier,
          baseScore: m.baseScore,
          ...core.facts.get(row.id),
        },
      ];
    });

    const calendar = await getBriefingCalendarHints(gate, now, timeZone);
    const progress = await getBriefingProgressStats(gate, now);

    const payload = {
      date: formatInTimeZone(now, timeZone, "EEEE, MMMM d"),
      tasksDueToday,
      tasksDueThisWeek,
      dangerZoneTasks,
      slippedTasks,
      totalPendingTasks: core.filtered.length,
      freeHoursToday: calendar.freeHoursToday,
      nextEvent: calendar.nextEvent,
      classesToday: [],
      nextClass: null,
      ...(await moduleBriefing(gate.db, userId, { now, timeZone }, gate.live)),
      topTasks,
      tasksCompletedToday: progress.tasksCompletedToday,
      tasksCompletedThisWeek: progress.tasksCompletedThisWeek,
      avgTasksPerDay: progress.avgTasksPerDay,
    };

    return NextResponse.json(payload);
  } catch (error) {
    logger.error(
      "Sigwald focus briefing failed",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to load briefing" },
      { status: 500 }
    );
  }
}
