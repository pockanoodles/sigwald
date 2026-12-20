/**
 * The guarantee (Layer 2): every switch, turned off on its own with its
 * module on, takes out exactly its own part of the module. Its hooks and
 * jobs stop, its inputs answer 409 (or keep what they're sent, hidden, when
 * declared so), what it owns leaves every read, and what depends on it waits.
 * With every switch off at once, Focus and the calendar still build.
 */
import fs from "node:fs";
import path from "node:path";

import { busyFeedIds } from "@/lib/busy-time";
import { prisma } from "@/lib/prisma";
import { buildFocusQueueCore } from "@/lib/sigwald/focus-queue-core";
import { frozenGoals } from "@/lib/sigwald/goal-rules";

import { moduleOffResponse } from "@/modules/api";
import { FUNCTIONS, claimPaused } from "@/modules/functions";
import { loadGate } from "@/modules/gate";
import { contributionsFor, proofPaused } from "@/modules/hooks";
import { MODULES } from "@/modules";

import { resetDb, setFunctionsOff } from "./harness";
import { makeWorld, type World } from "./fixtures";

const ROOT = path.resolve(__dirname, "../..");
const SWITCHES = FUNCTIONS.filter((f) => f.switch);

let w: World;
beforeEach(async () => {
  await resetDb();
  w = await makeWorld();
});
afterAll(() => prisma.$disconnect());

it("has the switches to test", () => {
  expect(SWITCHES.length).toBe(8);
});

describe.each(SWITCHES.map((f) => [f.id, f] as const))("%s off on its own", (id, f) => {
  beforeEach(() => setFunctionsOff(w.userId, f.module, [id]));

  it("is the only function that stops", async () => {
    const gate = await loadGate(w.userId);
    expect(FUNCTIONS.filter((g) => !gate.isLive(g.id)).map((g) => g.id)).toEqual([id]);
  });

  it("runs none of its hooks or jobs, and all of the module's others", async () => {
    const gate = await loadGate(w.userId);
    const c = contributionsFor(f.module, gate.live);
    const filled = [...Object.keys(c).filter((k) => k !== "jobs"), ...(c.jobs ?? []).map((j) => j.id)];
    for (const hook of f.hooks) expect(filled).not.toContain(hook);
    const others = FUNCTIONS.filter((g) => g.module === f.module && g.id !== id).flatMap((g) => g.hooks);
    const client = new Set(["Views", "Actions", "Settings", "Status", "FirstRun", "TaskBody", "TaskContext", "TaskPane", "useTasksLens"]);
    for (const hook of others.filter((h) => !client.has(h))) expect(filled).toContain(hook);
  });

  it("refuses its inputs with a 409, or keeps them hidden when declared so", async () => {
    const gate = await loadGate(w.userId);
    const m = MODULES.find((x) => x.id === f.module)!;
    for (const input of m.description.inputs.filter((i) => i.function === id)) {
      if (typeof input.via !== "object" || !("route" in input.via)) continue;
      const file = fs.readFileSync(path.join(ROOT, "src/app", input.via.route, "route.ts"), "utf8");
      if (input.whileOff === "stored") {
        expect(file).not.toContain("moduleOffResponse(");
      } else {
        expect(file).toContain(`"${id}"`);
        expect((await moduleOffResponse(gate, f.module, id))?.status).toBe(409);
      }
    }
  });

  it("hides what it owns, and only that", async () => {
    const { db } = await loadGate(w.userId);
    const sources = f.owns?.sources ?? [];
    const prefixes = f.owns?.feeds ?? [];
    const tasks = await db.task.findMany({ where: { userId: w.userId } });
    expect(tasks.filter((t) => t.source && sources.includes(t.source))).toEqual([]);
    expect(tasks.length).toBe(4 - (await prisma.task.count({ where: { source: { in: sources } } })));
    const feeds = await db.calendarFeed.findMany({ where: { userId: w.userId } });
    expect(feeds.filter((x) => prefixes.some((p) => x.url?.startsWith(p)))).toEqual([]);
    expect(feeds.length).toBe(3 - prefixes.length);
  });

  it("makes what depends on it wait", async () => {
    const gate = await loadGate(w.userId);
    for (const key of f.owns?.claims ?? []) {
      expect(claimPaused(key.endsWith(":") ? `${key}x` : key, gate.live)).toBe(true);
    }
    if (f.hooks.includes("proofItems")) expect(proofPaused(gate.live)).toBe(true);
    const boss = { id: "b", isBoss: true, taskSources: [], canvasAssignmentId: null };
    expect(frozenGoals([boss], gate.live).has("b")).toBe(id === "ladder.bosses");
  });
});

it("still builds Focus and the calendar with every switch off", async () => {
  for (const m of MODULES) {
    await setFunctionsOff(w.userId, m.id, SWITCHES.filter((f) => f.module === m.id).map((f) => f.id));
  }
  const gate = await loadGate(w.userId);
  const focus = (await buildFocusQueueCore(gate)).rows.map((r) => r.id);
  expect(focus).toEqual(expect.arrayContaining([w.tasks.canvas, w.tasks.own]));
  expect(focus).not.toContain(w.tasks.work);
  expect((await busyFeedIds(gate, null)).sort()).toEqual([w.feeds.own]);
});
