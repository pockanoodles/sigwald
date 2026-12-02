/**
 * Slipped and dropped work in the ranking: a task whose due passed before
 * today began isn't danger and doesn't jump today's work; one kept for "this
 * week" ranks by the day aimed at; a dropped one never ranks.
 */
import { deadlineCeilingOf } from "@/services/scheduling/SchedulingService";
import { SlotScorer } from "@/services/scheduling/SlotScorer";

import { aimedDue } from "@/lib/sigwald/due";
import { toTaskForRanking } from "@/lib/sigwald/focus-queue-core";
import {
  computeUrgencyTier,
  filterTasksForRanking,
  isDangerForFocus,
  orderTasksStage1,
} from "@/lib/sigwald/rank-stage1";

jest.mock("@/lib/prisma", () => ({ prisma: {} }));

const NY = "America/New_York";
// Wednesday 2 Dec 2026, 10:00 in New York.
const NOW = new Date("2026-12-02T15:00:00.000Z");
const HOUR = 3_600_000;

function task(
  id: string,
  due: Date | null,
  extra: { aimBy?: Date | null; droppedAt?: Date | null; impact?: number } = {}
) {
  return toTaskForRanking(
    {
      id,
      title: id,
      status: "todo",
      source: "CANVAS",
      dueDate: due,
      unlockAt: null,
      lockAt: null,
      duration: 30,
      impact: extra.impact ?? null,
      closedAt: null,
      droppedAt: extra.droppedAt ?? null,
      aimBy: extra.aimBy ?? null,
      priority: "medium",
      skipCount: 0,
      lastSkippedAt: null,
      createdAt: new Date("2026-11-01T12:00:00.000Z"),
    },
    NY,
    {},
    NOW
  );
}

describe("a task that slipped", () => {
  const monday = new Date("2026-11-30T22:00:00.000Z");

  it("isn't danger and has its own tier", () => {
    const t = task("old", monday);
    expect(t.slipped).toBe(true);
    expect(isDangerForFocus(t, NOW)).toBe(false);
    expect(computeUrgencyTier(t, NOW, false)).toBe("SLIPPED");
  });

  it("doesn't jump work due within the hour", () => {
    const old = task("old", monday, { impact: 0.9 });
    const soon = task("soon", new Date(NOW.getTime() + HOUR));
    const order = orderTasksStage1([old, soon], NOW, { slotMinutes: null });
    expect(order.map((t) => t.id)).toEqual(["soon", "old"]);
  });

  it("ranks by the day aimed at once kept for this week", () => {
    const sunday = new Date("2026-12-07T04:59:59.999Z");
    const t = task("kept", monday, { aimBy: sunday });
    expect(t.dueDate).toEqual(sunday);
    expect(t.slipped).toBe(false);
    expect(computeUrgencyTier(t, NOW, false)).toBe("NORMAL");
  });

  it("slips again when the day aimed at has passed", () => {
    const lastSunday = new Date("2026-11-30T04:59:59.999Z");
    const t = task("kept", new Date("2026-11-20T22:00:00.000Z"), {
      aimBy: lastSunday,
    });
    expect(t.slipped).toBe(true);
  });
});

describe("a dropped task", () => {
  it("never ranks", () => {
    const dropped = task("dropped", null, { droppedAt: NOW });
    const open = task("open", null);
    expect(
      filterTasksForRanking([dropped, open], NOW).map((t) => t.id)
    ).toEqual(["open"]);
  });
});

describe("the scheduler's deadline for a kept task", () => {
  const due = new Date("2026-11-30T22:00:00.000Z");
  const aim = new Date("2026-12-09T04:59:59.999Z");

  it("is the day aimed at once it slipped and was kept", () => {
    expect(
      deadlineCeilingOf({ lockAt: null, dueDate: due, aimBy: aim })
    ).toEqual(aim);
  });

  it("is the due otherwise, and the lock date above both", () => {
    expect(
      deadlineCeilingOf({ lockAt: null, dueDate: due, aimBy: null })
    ).toEqual(due);
    const lock = new Date("2026-12-01T05:00:00.000Z");
    expect(
      deadlineCeilingOf({ lockAt: lock, dueDate: due, aimBy: aim })
    ).toEqual(lock);
  });
});

describe("the due that counts", () => {
  const due = new Date("2026-11-30T22:00:00.000Z");
  const aim = new Date("2026-12-09T04:59:59.999Z");

  it("is the day aimed at when it's later than the due", () => {
    expect(aimedDue(due, aim)).toEqual(aim);
    expect(aimedDue(null, aim)).toEqual(aim);
  });

  it("is the due when there's no later aim", () => {
    expect(aimedDue(due, null)).toEqual(due);
    expect(aimedDue(aim, due)).toEqual(aim);
  });
});

describe("scoring a slot for a kept task", () => {
  // The scorer reads the clock; pin it so the dates below stay ahead of it.
  beforeAll(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterAll(() => {
    jest.useRealTimers();
  });
  const slot = {
    start: new Date(NOW.getTime() + HOUR),
    end: new Date(NOW.getTime() + 2 * HOUR),
    isWithinWorkHours: true,
    hasBufferTime: true,
  };
  const settings = {
    workDays: "[1,2,3,4,5]",
    workHourStart: 9,
    workHourEnd: 17,
    bufferMinutes: 15,
    highEnergyStart: null,
    highEnergyEnd: null,
    mediumEnergyStart: null,
    mediumEnergyEnd: null,
    lowEnergyStart: null,
    lowEnergyEnd: null,
    groupByProject: false,
  };
  const proximity = (t: Record<string, unknown>) =>
    new SlotScorer(settings as never).scoreSlot(
      slot as never,
      {
        priority: null,
        energyLevel: null,
        preferredTime: null,
        projectId: null,
        ...t,
      } as never
    ).factors.deadlineProximity;
  const lateDue = new Date("2026-11-20T22:00:00.000Z");
  const nextWeek = new Date("2026-12-09T04:59:59.999Z");

  it("reads the day aimed at, not the old due", () => {
    expect(
      proximity({ dueDate: lateDue, aimBy: nextWeek, lockAt: null })
    ).toBeLessThan(proximity({ dueDate: lateDue, aimBy: null, lockAt: null }));
  });

  it("reads the lock when it comes before the aim", () => {
    const lockToday = new Date(NOW.getTime() + 3 * HOUR);
    expect(
      proximity({ dueDate: lateDue, aimBy: nextWeek, lockAt: lockToday })
    ).toBeGreaterThan(
      proximity({ dueDate: lateDue, aimBy: nextWeek, lockAt: null })
    );
  });
});
