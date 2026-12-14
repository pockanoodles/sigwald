/**
 * A task's source says which module owns it (src/modules/functions.ts): the
 * gate hides it with that module. So the task routes refuse a source a
 * module owns, and refuse moving a module's task out from under it, while a
 * whole-task echo of the source a task already has still saves.
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { ownedSources } from "@/modules/functions";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/modules/gate", () =>
  jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
);
jest.mock("@/lib/prisma", () => ({
  prisma: {
    project: { count: jest.fn(async () => 1) },
    tag: { count: jest.fn() },
    goal: { count: jest.fn(async () => 1) },
    task: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    taskListMapping: { findFirst: jest.fn(async () => null) },
    taskGoalLink: { findMany: jest.fn(async () => []) },
  },
}));
jest.mock("@/modules/hooks", () => ({
  moduleTaskFacts: jest.fn(async () => new Map()),
  moduleOpenTaskWhere: jest.fn(() => []),
  tasksChanged: jest.fn(),
}));
jest.mock("@/lib/logger", () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

function req(url: string, method: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    body: JSON.stringify(body),
  });
}

const put = async (body: unknown) => {
  const { PUT } = await import("@/app/api/tasks/[id]/route");
  return PUT(req("/api/tasks/t1", "PUT", body), {
    params: Promise.resolve({ id: "t1" }),
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
});

describe("POST /api/tasks", () => {
  it.each(ownedSources())("refuses source %s", async (source) => {
    const { POST } = await import("@/app/api/tasks/route");
    const res = await POST(req("/api/tasks", "POST", { title: "x", source }));
    expect(res?.status).toBe(400);
    expect(db.task.create).not.toHaveBeenCalled();
  });

  it("still takes a source no module owns", async () => {
    db.task.create.mockResolvedValue({ id: "t1", title: "x", source: "venture:x" });
    const { POST } = await import("@/app/api/tasks/route");
    const res = await POST(
      req("/api/tasks", "POST", { title: "x", source: "venture:x" })
    );
    expect(res?.status).toBe(200);
    expect(db.task.create).toHaveBeenCalled();
  });
});

describe("PUT /api/tasks/[id]", () => {
  const row = (source: string | null) => ({
    id: "t1",
    userId: "u1",
    source,
    projectId: null,
    tags: [],
    goalLinks: [],
    goalsPinned: false,
  });

  it("refuses giving a hand-made task a module's source", async () => {
    db.task.findUnique.mockResolvedValue(row(null));
    const res = await put({ source: "WORK" });
    expect(res?.status).toBe(400);
    expect(db.task.update).not.toHaveBeenCalled();
  });

  it("refuses moving a module's task to another source", async () => {
    db.task.findUnique.mockResolvedValue(row("CANVAS"));
    const res = await put({ source: null });
    expect(res?.status).toBe(400);
    expect(db.task.update).not.toHaveBeenCalled();
  });

  it("saves a whole-task echo of the source it already has", async () => {
    db.task.findUnique.mockResolvedValue(row("CANVAS"));
    db.task.update.mockResolvedValue({ ...row("CANVAS"), title: "y" });
    const res = await put({ title: "y", source: "CANVAS" });
    expect(res?.status).toBe(200);
    expect(db.task.update).toHaveBeenCalled();
  });
});
