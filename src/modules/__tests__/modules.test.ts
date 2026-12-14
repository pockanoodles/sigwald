import {
  MODULES,
  RENAMED_FUNCTIONS,
  isModuleId,
  listingsOf,
  moduleForPath,
  moduleForSource,
  isModuleOrder,
  moveInOrder,
  resolveModuleStates,
  sourceClaims,
} from "@/modules";
import { FUNCTIONS, hiddenSources, liveFunctionsOf } from "@/modules/functions";
import { NICKNAME_MAX, cleanNickname, labelOf } from "@/modules/names";

const IDS = ["ladder", "work", "courses"];

describe("resolveModuleStates", () => {
  it("ships exactly Stats, Work and School, in that order", () => {
    expect(MODULES.map((m) => m.id)).toEqual(IDS);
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
      { id: "ladder", on: false, position: 0, saved: true, nickname: null, functionsOff: [] },
      { id: "work", on: false, position: 1, saved: false, nickname: null, functionsOff: [] },
      { id: "courses", on: true, position: 5, saved: true, nickname: null, functionsOff: [] },
    ]);
  });

  it("carries a nickname from the row", () => {
    const states = resolveModuleStates([
      { moduleId: "courses", enabled: true, position: 0, nickname: "School" },
    ]);
    expect(states.find((s) => s.id === "courses")?.nickname).toBe("School");
  });

  it("keeps only this module's switches from a row, once each", () => {
    const states = resolveModuleStates([
      {
        moduleId: "courses",
        enabled: true,
        position: 0,
        functionsOff: [
          "courses.classes",
          "courses.classes",
          "courses.search", // part of School: not a switch
          "work.calendar", // another module's
          "courses.gone", // a function this build doesn't ship
        ],
      },
    ]);
    expect(states.find((s) => s.id === "courses")?.functionsOff).toEqual(["courses.classes"]);
  });

  it("carries a renamed switch forward to every function it became", () => {
    for (const [old, now] of Object.entries(RENAMED_FUNCTIONS)) {
      expect(FUNCTIONS.map((f) => f.id)).not.toContain(old);
      for (const id of now) expect(FUNCTIONS.find((f) => f.id === id)?.switch).toBe(true);
    }
  });

  it("ignores rows for modules this build doesn't ship", () => {
    const states = resolveModuleStates([
      { moduleId: "gone", enabled: true, position: 0 },
    ]);
    expect(states.map((s) => s.id)).not.toContain("gone");
  });

  it("ignores rows for modules that were cut (people, code, a connector)", () => {
    const states = resolveModuleStates([
      { moduleId: "people", enabled: true, position: 0 },
      { moduleId: "code", enabled: true, position: 1 },
      { moduleId: "github", enabled: true, position: 2 },
    ]);
    expect(states.map((s) => s.id)).toEqual(IDS);
    expect(states.every((s) => !s.saved)).toBe(true);
  });

  it("breaks a tie in position by catalog order", () => {
    const states = resolveModuleStates([
      { moduleId: "courses", enabled: true, position: 0 },
      { moduleId: "ladder", enabled: true, position: 0 },
    ]);
    expect(states.map((s) => s.id)).toEqual(["ladder", "courses", "work"]);
  });
});

describe("hiddenSources", () => {
  it("hides each module's tasks only while it's off", () => {
    expect(hiddenSources(liveFunctionsOf(resolveModuleStates([])))).toEqual([
      "CODE",
      "WORK",
      "CANVAS",
    ]);
    expect(
      hiddenSources(
        liveFunctionsOf(resolveModuleStates(
          MODULES.map((m, position) => ({
            moduleId: m.id,
            enabled: true,
            position,
          }))
        ))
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

  it("takes an order only when it names every module once", () => {
    expect(isModuleOrder(["work", "ladder", "courses"])).toBe(true);
    expect(isModuleOrder(["work", "ladder"])).toBe(false);
    expect(isModuleOrder(["work", "work", "courses"])).toBe(false);
    expect(isModuleOrder(["work", "ladder", "settings"])).toBe(false);
    expect(isModuleOrder(["work", "ladder", 3])).toBe(false);
  });

  it("moves a dragged module to where it was dropped", () => {
    expect(moveInOrder(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveInOrder(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveInOrder(["a", "b", "c"], 1, 1)).toEqual(["a", "b", "c"]);
    expect(moveInOrder(["a", "b", "c"], 0, 5)).toEqual(["a", "b", "c"]);
  });
});

describe("listings", () => {
  it("tells the browser which modules have a row", () => {
    const listings = listingsOf(
      resolveModuleStates([{ moduleId: "work", enabled: false, position: 9 }])
    );
    expect(listings.find((l) => l.id === "work")).toMatchObject({
      saved: true,
      on: false,
    });
    expect(listings.find((l) => l.id === "ladder")?.saved).toBe(false);
  });

  it("lets a goal claim Code's work whole, through Stats", () => {
    expect(moduleForSource("CODE")?.id).toBe("ladder");
    expect(sourceClaims().map((c) => c["key"])).toContain("CODE");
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

describe("nicknames", () => {
  const school = MODULES.find((m) => m.id === "courses")!;

  it("shows the nickname where one is set, else the short name", () => {
    expect(labelOf(school, "School")).toBe("School");
    expect(labelOf(school, null)).toBe("NEU Undergrad");
  });

  it("stores a nickname trimmed, and empty as none", () => {
    expect(cleanNickname("  My   school ")).toBe("My school");
    expect(cleanNickname("   ")).toBeNull();
    expect(cleanNickname(null)).toBeNull();
  });

  it("refuses a nickname that isn't a string or won't fit the rail", () => {
    expect(cleanNickname(3)).toBeUndefined();
    expect(cleanNickname("x".repeat(NICKNAME_MAX + 1))).toBeUndefined();
    expect(cleanNickname("x".repeat(NICKNAME_MAX))).toBe(
      "x".repeat(NICKNAME_MAX)
    );
  });
});
