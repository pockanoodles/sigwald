/**
 * The core's rules that need a whole run to prove:
 *  - Off never deletes (rule 4): every module's jobs settled, then each module
 *    turned off, everything run, and turned back on, leaves no table smaller.
 *  - A sync run twice writes nothing the second time (rule 9): every module
 *    job and the code-day import.
 */
import { prisma } from "@/lib/prisma";

import { runModuleJobs } from "@/lib/sigwald/job-sync-runner";

import { functionsCameOn, tasksChanged } from "@/modules/hooks";
import { importWorkDays, parseWorkDays } from "@/modules/ladder/code/worklog";
import type { ModuleId } from "@/modules/types";

import { resetDb, rowCounts, setModule } from "./harness";
import { makeWorld } from "./fixtures";
import { snapshot } from "./snapshot";
import { seedForJobs } from "./world-jobs";

const NOW = new Date("2026-12-14T17:00:00Z");

beforeEach(async () => {
  await resetDb();
  jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "setTimeout", "setInterval", "queueMicrotask"] });
});
afterEach(() => jest.useRealTimers());
afterAll(() => prisma.$disconnect());

const DAYS = parseWorkDays({
  days: [
    {
      repo: "pockanoodles/sigwald",
      day: "2026-12-13",
      commits: 3,
      subjects: ["feat: one gate", "test: the rules", "docs: the plan"],
      lastAt: "2026-12-13T23:10:00Z",
    },
  ],
});

it("turning any module off and on deletes nothing", async () => {
  const { userId } = await makeWorld();
  await seedForJobs(userId);
  await runModuleJobs();
  const before = await rowCounts();

  for (const id of ["courses", "work", "ladder"] as ModuleId[]) {
    await setModule(userId, id, false);
    await runModuleJobs();
    await tasksChanged(prisma, userId);
    await setModule(userId, id, true);
    await functionsCameOn(prisma, userId);
    await runModuleJobs();
  }

  const after = await rowCounts();
  const shrank = Object.keys(before).filter((m) => after[m] < before[m]);
  expect(shrank).toEqual([]);
});

it("every module job, run twice, writes nothing the second time", async () => {
  const { userId } = await makeWorld();
  await seedForJobs(userId);
  await runModuleJobs();
  const once = await snapshot();
  await runModuleJobs();
  expect(await snapshot()).toBe(once);
  expect(await prisma.calendarEvent.count({ where: { feed: { url: "school:classes" } } })).toBeGreaterThan(0);
});

it("the code-day import, sent twice, writes nothing the second time", async () => {
  if (typeof DAYS === "string") throw new Error(DAYS);
  const { userId } = await makeWorld();
  await prisma.$transaction((tx) => importWorkDays(tx, userId, DAYS));
  const once = await snapshot();
  const again = await prisma.$transaction((tx) => importWorkDays(tx, userId, DAYS));
  expect(again.changed).toEqual([]);
  expect(await snapshot()).toBe(once);
});
