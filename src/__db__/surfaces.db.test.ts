/**
 * Off means off on every surface (rule 1) and busy never goes beyond what you
 * see (rule 8): with a module off, nothing it owns reaches Focus, search,
 * the iCal feed or busy time. With every module off, Focus and the calendar
 * still build from the core's own work.
 */
import { NextRequest } from "next/server";

import { GET as icalFeed } from "@/app/api/calendar/plan/[token]/route";
import { busyFeedIds } from "@/lib/busy-time";
import { hashToken } from "@/lib/ical-out";
import { prisma } from "@/lib/prisma";
import { searchEverything } from "@/lib/search/search";
import { buildFocusQueueCore } from "@/lib/sigwald/focus-queue-core";

import { loadGate } from "@/modules/gate";
import type { ModuleId } from "@/modules/types";

import { resetDb, setModule } from "./harness";
import { makeWorld, type World } from "./fixtures";

let w: World;
const titles: Record<string, string> = {};

beforeEach(async () => {
  await resetDb();
  w = await makeWorld();
  await prisma.calendarSubscription.create({ data: { userId: w.userId, tokenHash: hashToken("tok") } });
  for (const t of await prisma.task.findMany()) titles[t.id] = t.title;
  for (const e of await prisma.calendarEvent.findMany()) titles[e.id] = e.title;
});
afterAll(() => prisma.$disconnect());

async function ical(): Promise<string> {
  const res = await icalFeed(new NextRequest("http://test/api/calendar/plan/tok.ics"), {
    params: Promise.resolve({ token: "tok.ics" }),
  });
  return res.text();
}

async function surfaces() {
  const gate = await loadGate(w.userId);
  const focus = (await buildFocusQueueCore(gate)).rows.map((r) => r.id);
  const busy = await busyFeedIds(gate, null);
  const search = JSON.stringify(await searchEverything(gate, "-"));
  return { focus, busy, search, ical: await ical() };
}

const OWNED: [ModuleId, { tasks: (keyof World["tasks"])[]; feeds: (keyof World["feeds"])[] }][] = [
  ["courses", { tasks: ["canvas"], feeds: ["classes"] }],
  ["work", { tasks: ["work"], feeds: ["shifts"] }],
  ["ladder", { tasks: ["code"], feeds: [] }],
];

describe.each(OWNED)("%s off", (module, owned) => {
  it("leaves nothing it owns on any surface", async () => {
    await setModule(w.userId, module, false);
    const s = await surfaces();
    for (const k of owned.tasks) {
      const id = w.tasks[k];
      expect(s.focus).not.toContain(id);
      expect(s.search).not.toContain(titles[id]);
      expect(s.ical).not.toContain(titles[id]);
    }
    for (const k of owned.feeds) {
      expect(s.busy).not.toContain(w.feeds[k]);
      expect(s.search).not.toContain(titles[w.events[k]]);
      expect(s.ical).not.toContain(titles[w.events[k]]);
    }
  });
});

it("shows and counts as busy everything while every module is on", async () => {
  const s = await surfaces();
  expect(s.focus).toEqual(expect.arrayContaining([w.tasks.canvas, w.tasks.work, w.tasks.own]));
  expect(s.busy.sort()).toEqual(Object.values(w.feeds).sort());
  expect(s.search).toContain(titles[w.tasks.canvas]);
  expect(s.search).toContain(titles[w.events.classes]);
  // The iCal feed carries planned tasks and Sigwald's own (LOCAL) calendars.
  expect(s.ical).toContain(titles[w.tasks.canvas]);
  expect(s.ical).toContain(titles[w.tasks.work]);
  expect(s.ical).toContain(titles[w.events.shifts]);
});

it("never counts a calendar you hid as busy, even a module's", async () => {
  await prisma.calendarFeed.update({ where: { id: w.feeds.classes }, data: { enabled: false } });
  const gate = await loadGate(w.userId);
  expect(await busyFeedIds(gate, null)).not.toContain(w.feeds.classes);
});

it("counts a module's shown calendar as busy even when Auto Schedule chose others", async () => {
  const gate = await loadGate(w.userId);
  const busy = await busyFeedIds(gate, JSON.stringify([w.feeds.own]));
  expect(busy.sort()).toEqual([w.feeds.own, w.feeds.classes, w.feeds.shifts].sort());
});

it("still builds Focus and the calendar with every module off", async () => {
  for (const id of ["courses", "work", "ladder"] as const) await setModule(w.userId, id, false);
  const s = await surfaces();
  expect(s.focus).toEqual([w.tasks.own]);
  expect(s.busy).toEqual([w.feeds.own]);
  expect(s.ical).toContain("BEGIN:VCALENDAR");
});
