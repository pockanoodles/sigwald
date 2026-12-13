import {
  afterTransitions,
  transitionTask,
  transitionTasks,
} from "@/lib/tasks/task-transition";

jest.mock("@/lib/prisma", () => ({ prisma: {} }));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
const tasksChanged = jest.fn();
jest.mock("@/modules/hooks", () => ({
  tasksChanged: (...args: unknown[]) => tasksChanged(...args),
}));
const trackChange = jest.fn();
jest.mock("@/lib/task-sync/task-change-tracker", () => ({
  TaskChangeTracker: jest.fn().mockImplementation(() => ({
    compareTaskObjects: () => ({}),
    trackChange,
  })),
}));

type Row = Record<string, unknown> & { id: string; userId: string };

/** Just enough of Prisma for the service: find, update and create tasks. */
function fakeDb(rows: Row[]) {
  const byId = new Map(rows.map((r) => [r.id, { ...r }]));
  const created: Record<string, unknown>[] = [];
  const db = {
    task: {
      findUnique: async ({
        where,
      }: {
        where: { id: string; userId: string };
      }) => {
        const r = byId.get(where.id);
        return r && r.userId === where.userId
          ? { tags: [], goalLinks: [], ...r }
          : null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const next = { ...byId.get(where.id)!, ...data };
        byId.set(where.id, next as Row);
        return next;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return data;
      },
    },
    taskListMapping: { findFirst: async () => null },
  };
  return { db, byId, created };
}

/** The fake, typed as the service's client. */
const asDb = (db: unknown) => db as Parameters<typeof transitionTask>[0];

const open = (id: string, extra: Record<string, unknown> = {}): Row => ({
  id,
  userId: "u1",
  title: id,
  status: "todo",
  completedAt: null,
  isRecurring: false,
  recurrenceRule: null,
  projectId: null,
  ...extra,
});

const NOW = new Date("2026-12-13T15:00:00Z");

beforeEach(() => {
  tasksChanged.mockReset();
  trackChange.mockReset();
});

describe("transitionTask", () => {
  it("stamps completedAt with now by default", async () => {
    const { db, byId } = fakeDb([open("a")]);
    await transitionTask(asDb(db), "u1", "a", "completed", NOW);
    expect(byId.get("a")).toMatchObject({
      status: "completed",
      completedAt: NOW,
    });
  });

  it("keeps the real completion time when one is given (Canvas: handed in)", async () => {
    const handedIn = new Date("2026-12-10T20:00:00Z");
    const { db, byId } = fakeDb([open("a")]);
    await transitionTask(asDb(db), "u1", "a", "completed", NOW, {
      completedAt: handedIn,
    });
    expect(byId.get("a")?.completedAt).toEqual(handedIn);
  });

  it("writes extra columns in the same update (Work: logged)", async () => {
    const { db, byId } = fakeDb([open("a")]);
    await transitionTask(asDb(db), "u1", "a", "completed", NOW, {
      extra: { syncStatus: "LOGGED" },
    });
    expect(byId.get("a")).toMatchObject({
      status: "completed",
      syncStatus: "LOGGED",
    });
  });

  it("reopening clears completedAt", async () => {
    const { db, byId } = fakeDb([
      open("a", { status: "completed", completedAt: NOW }),
    ]);
    await transitionTask(asDb(db), "u1", "a", "reopened", NOW);
    expect(byId.get("a")).toMatchObject({ status: "todo", completedAt: null });
  });

  it("rolls a recurring task over instead of closing it, ignoring a given stamp", async () => {
    const { db, byId, created } = fakeDb([
      open("r", {
        isRecurring: true,
        recurrenceRule: "FREQ=DAILY",
        dueDate: new Date("2026-12-13T00:00:00Z"),
      }),
    ]);
    await transitionTask(asDb(db), "u1", "r", "completed", NOW, {
      completedAt: new Date("2026-12-01T00:00:00Z"),
    });
    expect(byId.get("r")?.status).toBe("todo");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ status: "completed" });
  });

  it("drops the finished occurrence's aim and postpone on rollover", async () => {
    const { db, byId } = fakeDb([
      open("r", {
        isRecurring: true,
        recurrenceRule: "FREQ=DAILY",
        dueDate: new Date("2026-12-13T00:00:00Z"),
        aimBy: new Date("2026-12-19T00:00:00Z"),
        postponedUntil: new Date("2026-12-14T13:00:00Z"),
      }),
    ]);
    await transitionTask(asDb(db), "u1", "r", "completed", NOW);
    expect(byId.get("r")).toMatchObject({ aimBy: null, postponedUntil: null });
  });

  it("returns null for someone else's task", async () => {
    const { db } = fakeDb([open("a", { userId: "u2" })]);
    expect(
      await transitionTask(asDb(db), "u1", "a", "completed", NOW)
    ).toBeNull();
  });
});

describe("transitionTasks + afterTransitions", () => {
  it("moves each task, skips missing ones, and runs the hooks once per user", async () => {
    const { db, byId } = fakeDb([open("a"), open("b")]);
    const list = await transitionTasks(
      asDb(db),
      "u1",
      ["a", "missing", "b"],
      "completed",
      NOW
    );
    expect(list.map((t) => t.after.id)).toEqual(["a", "b"]);
    expect(byId.get("b")?.status).toBe("completed");

    await afterTransitions(list);
    expect(tasksChanged).toHaveBeenCalledTimes(1);
    expect(tasksChanged.mock.calls[0][1]).toBe("u1");
    expect(tasksChanged.mock.calls[0][2]).toEqual(["a", "b"]);
    // No mapped list, so nothing is recorded for the outbound sync.
    expect(trackChange).not.toHaveBeenCalled();
  });

  it("does nothing for an empty batch", async () => {
    await afterTransitions([]);
    expect(tasksChanged).not.toHaveBeenCalled();
  });
});
