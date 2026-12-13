const mockClient = {
  listActiveCourses: jest.fn(),
  listAssignments: jest.fn(),
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    taskProvider: { findFirst: jest.fn(), update: jest.fn() },
    course: { upsert: jest.fn(), update: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(), findMany: jest.fn() },
    task: { deleteMany: jest.fn() },
  },
}));
jest.mock("@/lib/canvas/canvas-client", () => ({
  ...jest.requireActual("@/lib/canvas/canvas-client"),
  createCanvasClient: () => mockClient,
  stopOnRefusedToken: jest.fn(),
}));
jest.mock("@/lib/canvas/sync-canvas-gradebook", () => ({
  syncCourseGradebook: jest.fn().mockResolvedValue({ activity: [], rowIds: new Set() }),
}));
jest.mock("@/lib/canvas/sync-canvas-tasks", () => ({
  normalizeCourseworkImpact: jest.fn(),
  projectCourseTasks: jest.fn().mockResolvedValue({ upserted: 0, removed: 0, activity: [] }),
}));
jest.mock("@/lib/canvas/sync-canvas-news", () => ({
  syncCanvasNews: jest.fn().mockResolvedValue({ announcements: 0, conversations: 0, activity: [], problems: [], incomplete: new Set() }),
}));
jest.mock("@/lib/canvas/sync-canvas-materials", () => ({
  MATERIALS_FULL_INTERVAL_MS: 1,
  syncCourseMaterials: jest.fn().mockResolvedValue({}),
}));
jest.mock("@/lib/canvas/activity", () => ({ recordActivity: jest.fn().mockResolvedValue(0) }));
jest.mock("@/modules/hooks", () => ({ tasksChanged: jest.fn() }));
jest.mock("@/lib/logger", () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

import { CanvasTokenRefused, stopOnRefusedToken } from "@/lib/canvas/canvas-client";
import { syncCanvasForUser } from "@/lib/canvas/sync-canvas";
import type { CanvasCourse } from "@/lib/canvas/types";
import { prisma } from "@/lib/prisma";

const db = prisma as unknown as {
  taskProvider: { findFirst: jest.Mock; update: jest.Mock };
  course: { upsert: jest.Mock; update: jest.Mock; updateMany: jest.Mock; deleteMany: jest.Mock; findMany: jest.Mock };
  task: { deleteMany: jest.Mock };
};

const course = (extra: Partial<CanvasCourse>) => ({ id: 7, name: "Intro", ...extra }) as CanvasCourse;

async function runAt(iso: string, courses: CanvasCourse[], assignments: unknown[] = []) {
  jest.useFakeTimers().setSystemTime(new Date(iso));
  mockClient.listActiveCourses.mockResolvedValue(courses);
  mockClient.listAssignments.mockResolvedValue(assignments);
  try {
    return await syncCanvasForUser("u1");
  } finally {
    jest.useRealTimers();
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  db.taskProvider.findFirst.mockResolvedValue({ id: "p1", accessToken: "t", serverUrl: "https://x.test" });
  db.taskProvider.update.mockResolvedValue({});
  db.course.upsert.mockResolvedValue({
    id: "row1", code: null, syllabusHtml: null, materialsSyncedAt: null, activitySince: null,
    currentScore: null, currentGrade: null,
  });
  db.course.update.mockResolvedValue({});
  db.course.updateMany.mockResolvedValue({ count: 0 });
  db.course.findMany.mockResolvedValue([]);
  db.task.deleteMany.mockResolvedValue({ count: 0 });
});

function expectNothingDeleted() {
  expect(db.course.deleteMany).not.toHaveBeenCalled();
  // The only task delete left is the orphan sweep, never one scoped to a course.
  for (const [arg] of db.task.deleteMany.mock.calls) {
    expect(arg.where.courseAssignment).toEqual({ is: null });
  }
}
const endedWhere = () => db.course.updateMany.mock.calls[0]?.[0]?.where;

describe("syncCanvasForUser liveness", () => {
  it("keeps another school's course over a break", async () => {
    const c = course({ name: "Biology 101", term: { name: "Fall", end_at: "2027-01-31T00:00:00Z" } });
    await runAt("2026-12-28T12:00:00Z", [c]);
    expect(db.course.upsert).toHaveBeenCalledTimes(1);
    expect(endedWhere().canvasId.notIn).toEqual(["7"]);
    expectNothingDeleted();
  });

  it("keeps a NEU course on 1 January", async () => {
    const c = course({ name: "CS2100 30394 Fundies SEC 02 Fall 2026 [BOS-1-TR]" });
    await runAt("2027-01-01T15:00:00Z", [c], [{ id: 1, due_at: "2026-12-14T00:00:00Z" }]);
    expect(db.course.upsert).toHaveBeenCalledTimes(1);
    expect(endedWhere().canvasId.notIn).toEqual(["7"]);
    expectNothingDeleted();
  });

  it("removes and ends nothing when Canvas returns no courses", async () => {
    await runAt("2027-01-01T15:00:00Z", []);
    expect(db.course.updateMany).not.toHaveBeenCalled();
    expectNothingDeleted();
  });

  it("removes nothing when the fetch fails", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2027-01-01T15:00:00Z"));
    mockClient.listActiveCourses.mockRejectedValue(new Error("Canvas API 500"));
    await expect(syncCanvasForUser("u1")).rejects.toThrow("500");
    jest.useRealTimers();
    expect(db.course.updateMany).not.toHaveBeenCalled();
    expectNothingDeleted();
  });

  it("marks a genuinely ended course ended and deletes nothing", async () => {
    const live = course({ id: 8, term: { end_at: "2027-05-01T00:00:00Z" } });
    const over = course({ id: 9, workflow_state: "completed" });
    await runAt("2026-12-20T12:00:00Z", [live, over]);
    const call = db.course.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ userId: "u1", endedAt: null, canvasId: { notIn: ["8"] } });
    expect(call.data).toEqual({ endedAt: new Date("2026-12-20T12:00:00Z") });
    expect(db.course.upsert).toHaveBeenCalledTimes(1);
    expectNothingDeleted();
  });

  it("leaves a course whose assignments fail as it was and syncs the rest", async () => {
    const dated = course({ id: 8, term: { end_at: "2027-05-01T00:00:00Z" } });
    const undated = course({ id: 9, name: "CS3000 Algo Fall 2026" });
    mockClient.listAssignments.mockRejectedValueOnce(new Error("Canvas API 403"));
    const stats = await runAt("2026-12-20T12:00:00Z", [dated, undated]);
    expect(db.course.upsert).toHaveBeenCalledTimes(1);
    expect(endedWhere().canvasId.notIn).toEqual(["8", "9"]);
    expect(stats.failedCourses).toContain("9");
    expect(stats.problems.some((p) => /assignments failed/.test(p))).toBe(true);
    expectNothingDeleted();
  });

  it("still stops on a refused token while reading assignments", async () => {
    (stopOnRefusedToken as jest.Mock).mockImplementation(
      jest.requireActual("@/lib/canvas/canvas-client").stopOnRefusedToken
    );
    jest.useFakeTimers().setSystemTime(new Date("2026-12-20T12:00:00Z"));
    mockClient.listActiveCourses.mockResolvedValue([course({})]);
    mockClient.listAssignments.mockRejectedValue(new CanvasTokenRefused(null));
    await expect(syncCanvasForUser("u1")).rejects.toBeInstanceOf(CanvasTokenRefused);
    jest.useRealTimers();
    expect(db.course.updateMany).not.toHaveBeenCalled();
    (stopOnRefusedToken as jest.Mock).mockReset();
  });

  it("never brings in an untracked course with no dated work", async () => {
    const shell = course({ id: 5, name: "Ramp Up Biology 2024", created_at: "2024-07-01T00:00:00Z" });
    const stats = await runAt("2026-12-12T12:00:00Z", [shell], [{ id: 1, due_at: null }]);
    expect(db.course.upsert).not.toHaveBeenCalled();
    expect(stats.courseCount).toBe(0);
    expect(endedWhere().canvasId.notIn).toEqual(["5"]);
    expectNothingDeleted();
  });

  it("brings in a new term's course before its first due date", async () => {
    const spring = course({ id: 6, name: "CS3500 Spring 2027", created_at: "2026-11-20T00:00:00Z" });
    await runAt("2027-01-05T12:00:00Z", [spring], []);
    expect(db.course.upsert).toHaveBeenCalledTimes(1);
  });

  it("leaves a tracked, ended course with undated work ended", async () => {
    db.course.findMany.mockResolvedValue([{ canvasId: "7", endedAt: new Date("2026-11-01") }]);
    await runAt("2027-03-01T12:00:00Z", [course({ created_at: "2025-01-01T00:00:00Z" })], [{ id: 1, due_at: null }]);
    expect(db.course.upsert).not.toHaveBeenCalled();
    expect(endedWhere().canvasId.notIn).toEqual(["7"]);
  });

  it("keeps a tracked course live when it has no dated work", async () => {
    db.course.findMany.mockResolvedValue([{ canvasId: "7", endedAt: null }]);
    await runAt("2027-03-01T12:00:00Z", [course({})], []);
    expect(db.course.upsert).toHaveBeenCalledTimes(1);
    expect(endedWhere().canvasId.notIn).toEqual(["7"]);
  });

  it("leaves an ended course ended when there's no evidence", async () => {
    db.course.findMany.mockResolvedValue([{ canvasId: "7", endedAt: new Date("2026-11-01") }]);
    await runAt("2027-03-01T12:00:00Z", [course({})], []);
    expect(db.course.upsert).not.toHaveBeenCalled();
  });

  it("clears the marker when a course is live again", async () => {
    await runAt("2026-12-20T12:00:00Z", [course({ term: { end_at: "2027-05-01T00:00:00Z" } })]);
    expect(db.course.upsert.mock.calls[0][0].update.endedAt).toBeNull();
  });
});
