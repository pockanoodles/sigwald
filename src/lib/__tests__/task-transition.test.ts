/**
 * Done goes through one service: completing a recurring task from the task
 * list (PUT) or from Focus (and so the SDK and MCP) files the finished
 * occurrence, moves the task to its next due date and records exactly one
 * sync change.
 */
import { NextRequest } from "next/server";

import { PUT } from "@/app/api/tasks/[id]/route";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { handleSigwaldFocusInteraction } from "@/lib/sigwald/focus-interaction";

import { tasksChanged } from "@/modules/hooks";

const trackChange = jest.fn();
jest.mock("@/lib/task-sync/task-change-tracker", () => ({
  TaskChangeTracker: jest.fn().mockImplementation(() => ({
    compareTaskObjects: () => ({ status: "completed" }),
    trackChange: (...args: unknown[]) => trackChange(...args),
  })),
}));
jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/user-time-zone", () => ({
  userTimeZone: jest.fn().mockResolvedValue("UTC"),
}));
jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));
jest.mock("@/modules", () => ({
  ...jest.requireActual("@/modules"),
  canDrop: () => true,
}));
jest.mock("@/modules/hooks", () => ({
  moduleTaskFacts: jest.fn(async () => new Map()),
  tasksChanged: jest.fn(),
}));
jest.mock("@/modules/gate", () =>
  jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
);
jest.mock("@/lib/prisma", () => {
  const task = {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn(),
    update: jest.fn(),
  };
  const tx = {
    taskInteraction: { create: jest.fn().mockResolvedValue({ id: "i1" }) },
    task,
    taskListMapping: { findFirst: jest.fn() },
  };
  return {
    prisma: {
      ...tx,
      taskGoalLink: { findMany: jest.fn(async () => []) },
      project: { count: jest.fn() },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

const recurring = {
  id: "t1",
  userId: "u1",
  title: "Water plants",
  description: null,
  status: "todo",
  isRecurring: true,
  recurrenceRule: "FREQ=DAILY",
  dueDate: new Date("2026-12-02T00:00:00.000Z"),
  startDate: null,
  projectId: "p1",
  source: null,
  tags: [],
  goalLinks: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
  db.task.findFirst.mockResolvedValue({
    id: "t1",
    status: "todo",
    source: null,
  });
  db.task.findUnique.mockResolvedValue(recurring);
  db.task.update.mockImplementation(async ({ data }: { data: object }) => ({
    ...recurring,
    ...data,
  }));
  db.taskListMapping.findFirst.mockResolvedValue({ id: "m1" });
});

function expectRolledOverOnce() {
  expect(db.task.create).toHaveBeenCalledTimes(1);
  expect(db.task.create.mock.calls[0][0].data).toMatchObject({
    title: "Water plants",
    status: "completed",
    isRecurring: false,
  });
  expect(db.task.update.mock.calls[0][0].data).toMatchObject({
    status: "todo",
    dueDate: expect.any(Date),
  });
  expect(
    db.task.update.mock.calls[0][0].data.dueDate.getTime()
  ).toBeGreaterThan(recurring.dueDate.getTime());
  expect(trackChange).toHaveBeenCalledTimes(1);
  expect(trackChange.mock.calls[0][1]).toBe("UPDATE");
  expect(trackChange.mock.calls[0][5]).toBe("m1");
  expect(tasksChanged).toHaveBeenCalled();
}

describe("completing a recurring task", () => {
  it("rolls over and syncs from the task PUT", async () => {
    const res = await PUT(
      new NextRequest("http://localhost/api/tasks/t1", {
        method: "PUT",
        body: JSON.stringify({ status: "completed" }),
      }),
      { params: Promise.resolve({ id: "t1" }) }
    );
    expect(res.status).toBe(200);
    expectRolledOverOnce();
  });

  it("rolls over and syncs from Focus (the SDK and MCP use this route)", async () => {
    const res = await handleSigwaldFocusInteraction(
      new NextRequest("http://localhost/api/sigwald/focus/interact", {
        method: "POST",
        body: JSON.stringify({
          taskId: "t1",
          action: "COMPLETED",
          sessionId: "s1",
        }),
      }),
      "test"
    );
    expect(res.status).toBe(200);
    expectRolledOverOnce();
  });

  it("clears completedAt when the PUT reopens a done task", async () => {
    db.task.findUnique.mockResolvedValue({
      ...recurring,
      isRecurring: false,
      status: "completed",
      completedAt: new Date(),
    });
    await PUT(
      new NextRequest("http://localhost/api/tasks/t1", {
        method: "PUT",
        body: JSON.stringify({ status: "todo" }),
      }),
      { params: Promise.resolve({ id: "t1" }) }
    );
    expect(db.task.update.mock.calls[0][0].data).toMatchObject({
      status: "todo",
      completedAt: null,
    });
  });
});
