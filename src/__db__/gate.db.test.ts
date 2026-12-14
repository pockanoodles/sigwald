/**
 * Off means off, at the gate (rule 1): what a function owns leaves every
 * read, update and delete through `gate.db` while its module is off, and is
 * all there again once it's back on. Nothing is deleted (rule 4).
 */
import { prisma } from "@/lib/prisma";

import { loadGate } from "@/modules/gate";
import type { ModuleId } from "@/modules/types";

import { resetDb, setModule } from "./harness";
import { makeWorld, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  await resetDb();
  w = await makeWorld();
});
afterAll(() => prisma.$disconnect());

/** What each module owns in the world, and what's left with it off. */
const CASES: [ModuleId, { tasks: (keyof World["tasks"])[]; feeds: (keyof World["feeds"])[] }][] = [
  ["courses", { tasks: ["canvas"], feeds: ["classes"] }],
  ["work", { tasks: ["work"], feeds: ["shifts"] }],
  ["ladder", { tasks: ["code"], feeds: [] }],
];

describe.each(CASES)("%s off", (module, owned) => {
  const hiddenTasks = () => owned.tasks.map((k) => w.tasks[k]);
  const hiddenFeeds = () => owned.feeds.map((k) => w.feeds[k]);
  const hiddenEvents = () => owned.feeds.map((k) => w.events[k]);

  it("hides exactly what it owns from every read", async () => {
    await setModule(w.userId, module, false);
    const { db } = await loadGate(w.userId);

    const tasks = (await db.task.findMany({ where: { userId: w.userId } })).map((t) => t.id);
    expect(tasks.sort()).toEqual(
      Object.values(w.tasks).filter((id) => !hiddenTasks().includes(id)).sort()
    );
    for (const id of hiddenTasks()) {
      expect(await db.task.findUnique({ where: { id } })).toBeNull();
      expect(await db.task.findFirst({ where: { id } })).toBeNull();
    }
    expect(await db.task.count({ where: { userId: w.userId } })).toBe(tasks.length);

    const feeds = (await db.calendarFeed.findMany({ where: { userId: w.userId } })).map((f) => f.id);
    expect(feeds.sort()).toEqual(
      Object.values(w.feeds).filter((id) => !hiddenFeeds().includes(id)).sort()
    );
    const events = (await db.calendarEvent.findMany({})).map((e) => e.id);
    expect(events.sort()).toEqual(
      Object.values(w.events).filter((id) => !hiddenEvents().includes(id)).sort()
    );
  });

  it("can't change or delete what it hides", async () => {
    await setModule(w.userId, module, false);
    const { db } = await loadGate(w.userId);
    const ids = hiddenTasks();
    expect((await db.task.updateMany({ where: { id: { in: ids } }, data: { title: "x" } })).count).toBe(0);
    expect((await db.task.deleteMany({ where: { id: { in: ids } } })).count).toBe(0);
    for (const id of ids) {
      await expect(db.task.delete({ where: { id } })).rejects.toThrow();
    }
    expect((await db.calendarFeed.deleteMany({ where: { id: { in: hiddenFeeds() } } })).count).toBe(0);
    expect((await db.calendarEvent.deleteMany({ where: { id: { in: hiddenEvents() } } })).count).toBe(0);
    expect(await prisma.task.count({ where: { id: { in: ids }, title: { not: "x" } } })).toBe(ids.length);
  });

  it("brings it all back when it's on again, nothing lost", async () => {
    await setModule(w.userId, module, false);
    await setModule(w.userId, module, true);
    const { db } = await loadGate(w.userId);
    expect(await db.task.count({ where: { userId: w.userId } })).toBe(4);
    expect(await db.calendarFeed.count({ where: { userId: w.userId } })).toBe(3);
    expect(await db.calendarEvent.count({})).toBe(3);
  });
});
