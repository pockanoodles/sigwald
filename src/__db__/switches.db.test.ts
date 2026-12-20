/**
 * PATCH /api/modules/:id { functions }: a switch turned off or on lands
 * exactly, two at once both land, a module nobody touched keeps its default
 * place and state, only this module's switches are taken, and a switch
 * turned back on catches up.
 */
import { NextRequest } from "next/server";

import { PATCH } from "@/app/api/modules/[id]/route";
import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { applyGoalRules } from "@/lib/sigwald/goal-rules";

import { MODULES } from "@/modules";

import { makeTask, makeUser, resetDb, setModule } from "./harness";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));

let userId: string;
beforeEach(async () => {
  await resetDb();
  userId = await makeUser();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId });
});
afterAll(() => prisma.$disconnect());

function patch(id: string, body: unknown) {
  return PATCH(
    new NextRequest(`http://localhost/api/modules/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) }
  );
}

const row = (moduleId: string) =>
  prisma.userModule.findUnique({ where: { userId_moduleId: { userId, moduleId } } });

it("turns one switch off and back on", async () => {
  await setModule(userId, "work", true);
  expect((await patch("work", { functions: { "work.calendar": false } })).status).toBe(200);
  expect((await row("work"))?.functionsOff).toEqual(["work.calendar"]);
  expect((await patch("work", { functions: { "work.calendar": true } })).status).toBe(200);
  expect((await row("work"))?.functionsOff).toEqual([]);
});

it("lands two switches flipped at once", async () => {
  await setModule(userId, "courses", true);
  await Promise.all([
    patch("courses", { functions: { "courses.classes": false } }),
    patch("courses", { functions: { "courses.grade-rank": false } }),
  ]);
  expect((await row("courses"))?.functionsOff.sort()).toEqual(["courses.classes", "courses.grade-rank"]);
});

it("lands several switches sent in one request as one edit", async () => {
  await setModule(userId, "courses", true);
  await patch("courses", { functions: { "courses.claims": false } });
  const res = await patch("courses", {
    functions: { "courses.classes": false, "courses.grade-rank": false, "courses.claims": true },
  });
  expect(res.status).toBe(200);
  expect((await row("courses"))?.functionsOff.sort()).toEqual(["courses.classes", "courses.grade-rank"]);
});

it("keeps an untouched module's default state and place on its first switch", async () => {
  const index = MODULES.findIndex((m) => m.id === "ladder");
  const res = await patch("ladder", { functions: { "ladder.lift": false } });
  expect(res.status).toBe(200);
  const saved = await row("ladder");
  expect(saved?.enabled).toBe(MODULES[index].defaultOn);
  expect(saved?.position).toBe(index);
  expect(saved?.functionsOff).toEqual(["ladder.lift"]);
});

it("takes only this module's switches", async () => {
  expect((await patch("courses", { functions: { "courses.search": false } })).status).toBe(400);
  expect((await patch("courses", { functions: { "work.calendar": false } })).status).toBe(400);
  expect((await patch("courses", { functions: { "courses.classes": "no" } })).status).toBe(400);
  expect((await patch("courses", { functions: {} })).status).toBe(400);
});

it("catches up when a switch comes back on", async () => {
  await setModule(userId, "courses", true);
  await setModule(userId, "ladder", true);
  const cycle = await prisma.goalCycle.create({
    data: { userId, theme: "Winter", startDate: new Date("2026-12-01T12:00:00Z"), endDate: new Date("2027-01-31T12:00:00Z") },
  });
  const goal = await prisma.goal.create({ data: { userId, cycleId: cycle.id, title: "Pass", taskSources: ["CANVAS"] } });
  await patch("courses", { functions: { "courses.claims": false } });
  const task = await makeTask(userId, { source: "CANVAS" });
  await applyGoalRules(prisma, userId);
  expect(await prisma.taskGoalLink.count({ where: { goalId: goal.id } })).toBe(0);

  await patch("courses", { functions: { "courses.claims": true } });
  for (let i = 0; i < 40 && (await prisma.taskGoalLink.count({ where: { goalId: goal.id } })) === 0; i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  expect(await prisma.taskGoalLink.findMany({ where: { goalId: goal.id }, select: { taskId: true } })).toEqual([
    { taskId: task.id },
  ]);
});
