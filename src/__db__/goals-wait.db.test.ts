/**
 * The one pause: a goal or boss that depends on a function that's off waits
 * instead of losing anything. Nothing is filed under it or taken off it, a
 * boss is neither felled nor moved, and once the function is back on it all
 * settles from the evidence as it then stands. Filing itself (Stats) is off
 * while Stats is, and catches up on every task when it's back.
 */
import { prisma } from "@/lib/prisma";

import { applyGoalRules } from "@/lib/sigwald/goal-rules";

import { functionsCameOn, tasksChanged } from "@/modules/hooks";

import { makeTask, makeUser, resetDb, setModule } from "./harness";

let userId: string;
let cycleId: string;

beforeEach(async () => {
  await resetDb();
  userId = await makeUser();
  await setModule(userId, "courses", true);
  await setModule(userId, "ladder", true);
  const cycle = await prisma.goalCycle.create({
    data: {
      userId,
      theme: "Winter",
      startDate: new Date("2026-12-01T12:00:00Z"),
      endDate: new Date("2027-01-31T12:00:00Z"),
    },
  });
  cycleId = cycle.id;
});
afterAll(() => prisma.$disconnect());

const links = (goalId: string) =>
  prisma.taskGoalLink.findMany({ where: { goalId }, select: { taskId: true } }).then((r) => r.map((l) => l.taskId).sort());

async function canvasGoal() {
  return prisma.goal.create({ data: { userId, cycleId, title: "Pass the term", taskSources: ["CANVAS"] } });
}

it("a goal claiming School's work waits while School is off, then catches up", async () => {
  const goal = await canvasGoal();
  const before = await makeTask(userId, { source: "CANVAS" });
  await applyGoalRules(prisma, userId);
  expect(await links(goal.id)).toEqual([before.id]);

  await setModule(userId, "courses", false);
  const during = await makeTask(userId, { source: "CANVAS" });
  await applyGoalRules(prisma, userId);
  expect(await links(goal.id)).toEqual([before.id]); // kept, and nothing new filed

  await setModule(userId, "courses", true);
  await functionsCameOn(prisma, userId);
  expect(await links(goal.id)).toEqual([before.id, during.id].sort());
});

it("a boss on gradebook proof keeps its status and its work while School is off", async () => {
  const boss = await prisma.goal.create({
    data: { userId, cycleId, title: "Midterm", isBoss: true, canvasAssignmentId: "A1", status: "active" },
  });
  const work = await makeTask(userId, { source: "CANVAS" });
  await prisma.taskGoalLink.create({ data: { taskId: work.id, goalId: boss.id } });

  await setModule(userId, "courses", false);
  await applyGoalRules(prisma, userId);
  const after = await prisma.goal.findUniqueOrThrow({ where: { id: boss.id } });
  expect(after.status).toBe("active");
  expect(await links(boss.id)).toEqual([work.id]);
});

it("Stats off files nothing, and Stats back on files everything", async () => {
  const goal = await prisma.goal.create({
    data: { userId, cycleId, title: "Ship", taskSources: ["project:p1"] },
  });
  await prisma.project.create({ data: { id: "p1", userId, name: "Sigwald" } });
  await setModule(userId, "ladder", false);
  const task = await makeTask(userId, { projectId: "p1" });
  await tasksChanged(prisma, userId, [task.id]);
  expect(await links(goal.id)).toEqual([]);

  await setModule(userId, "ladder", true);
  await functionsCameOn(prisma, userId);
  expect(await links(goal.id)).toEqual([task.id]);
});
