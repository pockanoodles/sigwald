/** The harness itself: the database is up, migrated, and empties between files. */
import { prisma } from "@/lib/prisma";

import { makeTask, makeUser, resetDb, rowCounts } from "./harness";

beforeAll(resetDb);
afterAll(() => prisma.$disconnect());

it("starts from empty tables built by the migrations", async () => {
  const counts = await rowCounts();
  expect(Object.values(counts).every((n) => n === 0)).toBe(true);
  const userId = await makeUser();
  await makeTask(userId);
  expect((await rowCounts()).task).toBe(1);
  await resetDb();
  expect((await rowCounts()).task).toBe(0);
});
