/**
 * What every database test starts from: empty tables, and small makers for
 * the rows the core's rules are about.
 */
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import type { ModuleId } from "@/modules/types";

/** Every model the schema declares, by its client name ("calendarFeed"). */
export const MODELS = Prisma.dmmf.datamodel.models.map(
  (m) => m.name.charAt(0).toLowerCase() + m.name.slice(1)
);

/** Empties every table but the migrations' record. */
export async function resetDb(): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  await prisma.$executeRawUnsafe(
    `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`
  );
}

/** How many rows every model holds, to prove nothing went missing. */
export async function rowCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const model of MODELS) {
    const delegate = (prisma as unknown as Record<string, { count: () => Promise<number> }>)[model];
    counts[model] = await delegate.count();
  }
  return counts;
}

let made = 0;
const next = (prefix: string) => `${prefix}-${++made}`;

export async function makeUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `${next("user")}@example.test` },
  });
  return user.id;
}

/** Sets a module on or off for someone, as the Modules page does. */
export async function setModule(userId: string, id: ModuleId, on: boolean): Promise<void> {
  await prisma.userModule.upsert({
    where: { userId_moduleId: { userId, moduleId: id } },
    create: { userId, moduleId: id, enabled: on, position: 0 },
    update: { enabled: on },
  });
}

export async function makeTask(
  userId: string,
  data: Partial<Prisma.TaskUncheckedCreateInput> = {}
) {
  return prisma.task.create({
    data: { userId, title: next("task"), status: "todo", ...data },
  });
}

export async function makeFeed(
  userId: string,
  data: Partial<Prisma.CalendarFeedUncheckedCreateInput> = {}
) {
  return prisma.calendarFeed.create({
    data: { userId, name: next("feed"), type: "LOCAL", ...data },
  });
}

export async function makeEvent(
  feedId: string,
  start: Date,
  minutes = 60,
  data: Partial<Prisma.CalendarEventUncheckedCreateInput> = {}
) {
  return prisma.calendarEvent.create({
    data: {
      feedId,
      title: next("event"),
      start,
      end: new Date(start.getTime() + minutes * 60_000),
      ...data,
    },
  });
}

/** Turns these switches off inside a module that's on (and every other one back on). */
export async function setFunctionsOff(
  userId: string,
  id: ModuleId,
  off: string[]
): Promise<void> {
  await prisma.userModule.update({
    where: { userId_moduleId: { userId, moduleId: id } },
    data: { functionsOff: off },
  });
}
