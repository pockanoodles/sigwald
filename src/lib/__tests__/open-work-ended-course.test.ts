import { NextRequest } from "next/server";

import { GET } from "@/app/api/tasks/route";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { liveCourseWhere, openWorkWhere } from "@/lib/sigwald/open-work";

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
  moduleTaskFacts: jest.fn(async () => new Map()),
  tasksChanged: jest.fn(),
}));
jest.mock("@/modules/state", () => ({
  moduleView: jest.fn(async () => ({ isOn: () => true, hidden: [] })),
  visibleSourceWhere: jest.fn(() => ({})),
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

const live = {
  OR: [
    { courseAssignment: null },
    { courseAssignment: { course: { endedAt: null } } },
  ],
};

describe("tasks of an ended course", () => {
  it("liveCourseWhere keeps hand-made tasks and live courses only", () => {
    expect(liveCourseWhere()).toEqual(live);
  });

  it("openWorkWhere (ranked queue, next task, attention) applies it", () => {
    const where = openWorkWhere("u1", new Date());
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
