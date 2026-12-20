import { NextRequest } from "next/server";

import { GET } from "@/app/api/tasks/route";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { openWorkWhere } from "@/lib/sigwald/open-work";

import { liveCourseWhere } from "@/modules/courses/open-tasks";
import { openGate } from "@/modules/__tests__/test-gate";
import { functionById } from "@/modules/functions";
import { moduleOpenTaskWhere } from "@/modules/hooks";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: { task: { findMany: jest.fn(async () => []) } },
}));
jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));
jest.mock("@/modules/hooks", () => ({
  ...jest.requireActual("@/modules/hooks"),
  moduleTaskFacts: jest.fn(async () => new Map()),
  tasksChanged: jest.fn(),
}));
jest.mock("@/modules/gate", () =>
  jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

const live = {
  OR: [
    { courseAssignment: null },
    { courseAssignment: { course: { endedAt: null } } },
  ],
};

const everything = openGate("u1", db).live;

describe("tasks of an ended course", () => {
  it("Courses' rule keeps hand-made tasks and live courses only", () => {
    expect(liveCourseWhere).toEqual(live);
  });

  it("is Canvas sync's to give, and only while it's live", () => {
    expect(moduleOpenTaskWhere(everything)).toContainEqual(live);
    const off = new Set(everything);
    off.delete(functionById("courses.canvas-sync").id);
    expect(moduleOpenTaskWhere(off)).not.toContainEqual(live);
  });

  it("openWorkWhere (ranked queue, next task, attention) applies it", () => {
    const where = openWorkWhere("u1", new Date(), everything);
    expect(where.AND).toContainEqual(live);
  });

  it("the task list hides open ended-course tasks but keeps completed ones", async () => {
    (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
    await GET(new NextRequest("http://localhost/api/tasks"));
    const where = db.task.findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({
      OR: [{ status: "completed" }, live],
    });
  });
});
