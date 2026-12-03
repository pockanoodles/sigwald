import {
  MODULES,
  hiddenSourcesOf,
  isModuleId,
  isOffered,
  listingsOf,
  moduleForPath,
  moduleForSource,
  nextPosition,
  resolveModuleStates,
  sourceClaims,
} from "@/modules";

/** The modules that came before the marketplace, which keep their places at its head. */
const FIRST = [
  "ladder",
  "work",
  "courses",
  "people",
  "training",
  "nutrition",
  "code",
];
/** Everything after them, in catalog order. */
const LATER = MODULES.slice(FIRST.length);

describe("resolveModuleStates", () => {
  it("lists ready modules, then the ones in beta, then the parked ones", () => {
    const ids = MODULES.map((m) => m.id);
    expect(ids.slice(0, FIRST.length)).toEqual(FIRST);
    const rank = { ready: 0, beta: 1, parked: 2 } as const;
    const ranks = MODULES.map((m) => rank[m.stage]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it("gives a module nobody touched its default and its catalog place", () => {
    const states = resolveModuleStates([]);
    expect(states.map((s) => s.id)).toEqual(MODULES.map((m) => m.id));
    // A new install starts with every module off (Stats too, since 1.0).
    expect(states.every((s) => !s.on)).toBe(true);
  });

  it("lets a row override the default and order the rail", () => {
    const states = resolveModuleStates([
      { moduleId: "ladder", enabled: false, position: 0 },
      { moduleId: "courses", enabled: true, position: 5 },
    ]);
    expect(states).toEqual([
      { id: "ladder", on: false, position: 0, saved: true },
      { id: "work", on: false, position: 1, saved: false },
      { id: "people", on: false, position: 3, saved: false },
      { id: "training", on: false, position: 4, saved: false },
      { id: "courses", on: true, position: 5, saved: true },
      { id: "nutrition", on: false, position: 5, saved: false },
      { id: "code", on: false, position: 6, saved: false },
      ...LATER.map((m, i) => ({
        id: m.id,
        on: false,
        position: FIRST.length + i,
        saved: false,
      })),
    ]);
  });

  it("ignores rows for modules this build doesn't ship", () => {
    const states = resolveModuleStates([
      { moduleId: "gone", enabled: true, position: 0 },
    ]);
    expect(states.map((s) => s.id)).not.toContain("gone");
  });

  it("breaks a tie in position by catalog order", () => {
    const states = resolveModuleStates([
      { moduleId: "courses", enabled: true, position: 0 },
      { moduleId: "ladder", enabled: true, position: 0 },
    ]);
    expect(states.map((s) => s.id)).toEqual([
      "ladder",
      "courses",
      "work",
      "people",
      "training",
      "nutrition",
      "code",
      ...LATER.map((m) => m.id),
    ]);
  });
});

describe("hiddenSourcesOf", () => {
  it("hides each module's tasks only while it's off", () => {
    expect(hiddenSourcesOf(resolveModuleStates([]))).toEqual([
      "WORK",
      "CANVAS",
      "PEOPLE",
      "TRAINING",
      "CODE",
      ...LATER.flatMap((m) => m.sources),
    ]);
    expect(
      hiddenSourcesOf(
        resolveModuleStates(
          MODULES.map((m, position) => ({
            moduleId: m.id,
            enabled: true,
            position,
          }))
        )
      )
    ).toEqual([]);
  });
});

describe("lookups", () => {
  it("finds a module by its page, including the page's own paths", () => {
    expect(moduleForPath("/courses")?.id).toBe("courses");
    expect(moduleForPath("/goals/x")?.id).toBe("ladder");
    expect(moduleForPath("/coursesx")).toBeUndefined();
    expect(moduleForPath("/tasks")).toBeUndefined();
  });

  it("finds the module that owns a task source", () => {
    expect(moduleForSource("CANVAS")?.id).toBe("courses");
    expect(moduleForSource("GOOGLE")).toBeUndefined();
    expect(moduleForSource(null)).toBeUndefined();
  });

  it("knows its own ids", () => {
    expect(isModuleId("courses")).toBe(true);
    expect(isModuleId("settings")).toBe(false);
  });

  it("puts a module turned on after everything already in the rail", () => {
    expect(nextPosition([])).toBe(0);
    expect(
      nextPosition([
        { id: "courses", on: true, position: 0, saved: true },
        { id: "ladder", on: true, position: 3, saved: true },
      ])
    ).toBe(4);
  });
});

describe("stages", () => {
  const parked = MODULES.filter((m) => m.stage === "parked");

  it("never turns a parked module on by itself", () => {
    expect(parked.length).toBeGreaterThan(0);
    expect(parked.every((m) => !m.defaultOn)).toBe(true);
  });

  it("offers a parked module only to someone who has used it", () => {
    const m = parked[0];
    expect(isOffered(m, undefined)).toBe(false);
    expect(isOffered(m, { saved: false })).toBe(false);
    expect(isOffered(m, { saved: true })).toBe(true);
  });

  it("offers every module that isn't parked to everyone", () => {
    for (const m of MODULES.filter((x) => x.stage !== "parked")) {
      expect(isOffered(m, undefined)).toBe(true);
    }
  });

  it("tells the browser which modules have a row, so a parked one stays offered", () => {
    const listings = listingsOf(
      resolveModuleStates([
        { moduleId: parked[0].id, enabled: false, position: 9 },
      ])
    );
    const mine = listings.find((l) => l.id === parked[0].id);
    expect(mine).toMatchObject({ saved: true, on: false, stage: "parked" });
    expect(listings.find((l) => l.id === parked[1].id)?.saved).toBe(false);
  });
});

describe("sourceClaims", () => {
  it("offers goals each whole source a module labels, and only those", () => {
    const claims = sourceClaims();
    expect(claims.map((c) => c.key)).toEqual(
      MODULES.flatMap((m) => Object.keys(m.claimLabels ?? {}))
    );
    expect(claims.find((c) => c.key === "CANVAS")?.label).toBe(
      "All Canvas work"
    );
  });
});
