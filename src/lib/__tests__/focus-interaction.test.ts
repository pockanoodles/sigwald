/**
 * The interaction log's new actions: DROPPED lets a task go (and frees its
 * slot), RESTORED undoes it, KEPT aims a slipped task at the end of the
 * seventh day from today in the person's zone. A task its module plans
 * again can't be dropped.
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { handleSigwaldFocusInteraction } from "@/lib/sigwald/focus-interaction";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/user-time-zone", () => ({
  userTimeZone: jest.fn().mockResolvedValue("America/New_York"),
}));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock("@/lib/date-utils", () => ({
  ...jest.requireActual("@/lib/date-utils"),
  // Wednesday 2 Dec 2026, 10:00 in New York.
  newDate: () => new Date("2026-12-02T15:00:00.000Z"),
}));
jest.mock("@/modules/gate", () =>
  jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
);
jest.mock("@/lib/prisma", () => {
  const tx = {
    taskInteraction: { create: jest.fn().mockResolvedValue({ id: "i1" }) },
    task: { update: jest.fn() },
  };
  return {
    prisma: {
      task: { findFirst: jest.fn(), count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
      __tx: tx,
    },
  };
});

const tx = (prisma as unknown as { __tx: { task: { update: jest.Mock } } })
  .__tx;

function send(action: string) {
  return handleSigwaldFocusInteraction(
    new NextRequest("http://localhost/api/sigwald/focus/interact", {
      method: "POST",
      body: JSON.stringify({ taskId: "t1", action, sessionId: "s1" }),
    }),
    "test"
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
  (prisma.task.findFirst as jest.Mock).mockResolvedValue({
    id: "t1",
    status: "todo",
    source: "CANVAS",
  });
});

describe("the interaction log", () => {
  it("drops a task and frees the time held for it", async () => {
    const res = await send("DROPPED");
    expect(res.status).toBe(200);
    expect(tx.task.update).toHaveBeenCalledWith({
      where: { id: "t1", userId: "u1" },
      data: {
        droppedAt: new Date("2026-12-02T15:00:00.000Z"),
        scheduledStart: null,
        scheduledEnd: null,
        scheduleLocked: false,
      },
    });
  });

  it("brings a dropped task back", async () => {
    await send("RESTORED");
    expect(tx.task.update).toHaveBeenCalledWith({
      where: { id: "t1", userId: "u1" },
      data: { droppedAt: null },
    });
  });

  it("keeps a slipped task for this week: due by the end of next Tuesday", async () => {
    await send("KEPT");
    expect(tx.task.update).toHaveBeenCalledWith({
      where: { id: "t1", userId: "u1" },
      // 23:59:59.999 on Tuesday 8 Dec in New York.
      data: { aimBy: new Date("2026-12-09T04:59:59.999Z") },
    });
  });

  it("won't drop a task its module plans again", async () => {
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({
      id: "t1",
      status: "todo",
      source: "WORK",
    });
    const res = await send("DROPPED");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "not_droppable" });
    expect(tx.task.update).not.toHaveBeenCalled();
  });

  it("won't drop or keep a task that's already done", async () => {
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({
      id: "t1",
      status: "completed",
      source: null,
    });
    expect((await send("DROPPED")).status).toBe(409);
    expect((await send("KEPT")).status).toBe(409);
  });
});
