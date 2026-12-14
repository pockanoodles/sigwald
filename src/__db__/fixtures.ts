/**
 * One person with something from every function that owns data: a task from
 * each module's source, a hand-made task, each module's calendar with an
 * event, and a calendar of their own. Rule tests turn things off around it.
 */
import { prisma } from "@/lib/prisma";

import { makeEvent, makeFeed, makeTask, makeUser, setModule } from "./harness";

export interface World {
  userId: string;
  tasks: { canvas: string; work: string; code: string; own: string };
  feeds: { classes: string; shifts: string; own: string };
  events: { classes: string; shifts: string; own: string };
}

/** Tomorrow, on the hour: inside every window a surface reads (Focus, iCal). */
export const SOON = new Date(Math.ceil(Date.now() / 3600_000) * 3600_000 + 24 * 3600_000);
const HOUR = 3600_000;
/** A task scheduled into the plan, so the iCal feed carries it. */
const planned = (offset: number) => ({
  isAutoScheduled: true,
  scheduledStart: new Date(SOON.getTime() + offset * HOUR),
  scheduledEnd: new Date(SOON.getTime() + (offset + 1) * HOUR),
});

export async function makeWorld(): Promise<World> {
  const userId = await makeUser();
  for (const id of ["courses", "work", "ladder"] as const) await setModule(userId, id, true);
  const job = await prisma.job.create({ data: { userId, name: "Library desk" } });
  const [canvas, work, code, own] = await Promise.all([
    makeTask(userId, { source: "CANVAS", ...planned(6) }),
    makeTask(userId, { source: "WORK", ...planned(8) }),
    makeTask(userId, { source: "CODE", status: "completed", completedAt: SOON }),
    makeTask(userId, planned(10)),
  ]);
  const [classes, shifts, ownFeed] = await Promise.all([
    makeFeed(userId, { type: "SCHOOL", url: "school:classes", name: "Classes" }),
    makeFeed(userId, { url: `work:${job.id}`, name: job.name }),
    makeFeed(userId, { name: "Mine" }),
  ]);
  await prisma.job.update({ where: { id: job.id }, data: { feedId: shifts.id } });
  const [e1, e2, e3] = await Promise.all([
    makeEvent(classes.id, SOON),
    makeEvent(shifts.id, new Date(SOON.getTime() + 2 * 3600_000)),
    makeEvent(ownFeed.id, new Date(SOON.getTime() + 4 * 3600_000)),
  ]);
  return {
    userId,
    tasks: { canvas: canvas.id, work: work.id, code: code.id, own: own.id },
    feeds: { classes: classes.id, shifts: shifts.id, own: ownFeed.id },
    events: { classes: e1.id, shifts: e2.id, own: e3.id },
  };
}
