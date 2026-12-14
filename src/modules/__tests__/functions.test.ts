/**
 * One owner (the core's rule 6): every function has a stable id of its own,
 * and every slot, job, task source, calendar and goal claim belongs to
 * exactly one function. The descriptions test checks the same hooks against
 * the code, so ids map to wiring, not to the text.
 */
import { MODULES } from "@/modules";
import {
  FUNCTIONS,
  claimPaused,
  liveFunctionsOf,
  ownerOfClaim,
  ownerOfFeed,
  ownerOfSource,
  shownFeedWhere,
  shownTaskWhere,
} from "@/modules/functions";
import type { ModuleId } from "@/modules/types";

const ALL_ON = MODULES.map((m) => ({ id: m.id, on: true }));
const allOnBut = (off: ModuleId) => MODULES.map((m) => ({ id: m.id, on: m.id !== off }));

/** No two entries the same. */
const dupes = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);

describe("function ids", () => {
  it("are unique and start with their module's id", () => {
    expect(dupes(FUNCTIONS.map((f) => f.id))).toEqual([]);
    for (const f of FUNCTIONS) expect(f.id.startsWith(`${f.module}.`)).toBe(true);
  });

  it("are written by hand, never made from the line's text", () => {
    for (const f of FUNCTIONS) {
      expect(f.id).toMatch(/^[a-z]+\.[a-z0-9-]+$/);
      expect(f.does.toLowerCase().replace(/[^a-z0-9]+/g, "-")).not.toBe(f.id.split(".")[1]);
    }
  });
});

describe("one owner", () => {
  it("gives each slot and job of a module to exactly one function", () => {
    for (const m of MODULES) {
      const hooks = m.description.functions.flatMap((f) => f.hooks);
      expect(dupes(hooks)).toEqual([]);
    }
  });

  it("gives each task source, calendar prefix and claim key to exactly one function", () => {
    expect(dupes(FUNCTIONS.flatMap((f) => f.owns?.sources ?? []))).toEqual([]);
    expect(dupes(FUNCTIONS.flatMap((f) => f.owns?.feeds ?? []))).toEqual([]);
    expect(dupes(FUNCTIONS.flatMap((f) => f.owns?.claims ?? []))).toEqual([]);
  });

  it("finds the owner of each thing a module brings in", () => {
    expect(ownerOfSource("CANVAS")).toBe("courses.canvas-sync");
    expect(ownerOfSource("WORK")).toBe("work.timesheets");
    expect(ownerOfSource("CODE")).toBe("ladder.code-days");
    expect(ownerOfSource(null)).toBeUndefined();
    expect(ownerOfSource("OUTLOOK")).toBeUndefined();
    expect(ownerOfFeed("school:classes")).toBe("courses.classes");
    expect(ownerOfFeed("work:job-1")).toBe("work.calendar");
    expect(ownerOfFeed("https://example.test/cal.ics")).toBeUndefined();
    expect(ownerOfClaim("course:123")).toBe("courses.claims");
    expect(ownerOfClaim("CANVAS")).toBe("courses.claims");
    expect(ownerOfClaim("repo:a/b")).toBe("ladder.code-days");
    expect(ownerOfClaim("project:p1")).toBeUndefined();
  });

  it("ties every input and output to one of its module's functions", () => {
    for (const m of MODULES) {
      const ids = m.description.functions.map((f) => f.id);
      for (const input of m.description.inputs) expect(ids).toContain(input.function);
      for (const output of m.description.outputs.inside) expect(ids).toContain(output.function);
    }
  });
});

describe("the switches (agreed 2026-12-13)", () => {
  it("are exactly these eight; everything else goes only with its module", () => {
    expect(FUNCTIONS.filter((f) => f.switch).map((f) => f.id).sort()).toEqual(
      [
        "courses.grade-rank",
        "courses.classes",
        "courses.claims",
        "work.calendar",
        "work.timesheets",
        "ladder.bosses",
        "ladder.lift",
        "ladder.code-days",
      ].sort()
    );
  });
});

describe("live functions", () => {
  it("are every function of every module that's on", () => {
    expect(liveFunctionsOf(ALL_ON).size).toBe(FUNCTIONS.length);
    const live = liveFunctionsOf(allOnBut("courses"));
    expect([...live].some((id) => id.startsWith("courses."))).toBe(false);
    expect(live.has("work.calendar")).toBe(true);
  });

  it("hide only what a function that isn't live owns", () => {
    expect(shownTaskWhere(liveFunctionsOf(ALL_ON))).toEqual({});
    expect(shownFeedWhere(liveFunctionsOf(ALL_ON))).toEqual({});
    expect(shownTaskWhere(liveFunctionsOf(allOnBut("work")))).toEqual({
      OR: [{ source: null }, { source: { notIn: ["WORK"] } }],
    });
  });

  it("pause a goal's claim only while its owner is off", () => {
    expect(claimPaused("course:1", liveFunctionsOf(ALL_ON))).toBe(false);
    expect(claimPaused("course:1", liveFunctionsOf(allOnBut("courses")))).toBe(true);
    expect(claimPaused("project:p", liveFunctionsOf(allOnBut("courses")))).toBe(false);
  });
});
