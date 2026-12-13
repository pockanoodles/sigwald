import {
  DEFAULT_VIEW,
  VIEW_KEY,
  filterByShelf,
  functionCount,
  functionsLabel,
  readView,
  writeView,
} from "../grid-logic";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe("modules view preference", () => {
  it("shows the grid on the first visit", () => {
    expect(DEFAULT_VIEW).toBe("grid");
    expect(readView(memoryStorage())).toBe("grid");
    expect(readView(null)).toBe("grid");
  });

  it("switches and remembers the choice", () => {
    const s = memoryStorage();
    writeView(s, "list");
    expect(s.getItem(VIEW_KEY)).toBe("list");
    expect(readView(s)).toBe("list");
    writeView(s, "grid");
    expect(readView(s)).toBe("grid");
  });

  it("ignores a stored value it doesn't know", () => {
    const s = memoryStorage();
    s.setItem(VIEW_KEY, "table");
    expect(readView(s)).toBe("grid");
  });
});

describe("chips", () => {
  const mods = [
    { id: "a", shelf: "money" as const },
    { id: "b", shelf: "health" as const },
    { id: "c", shelf: "money" as const },
  ];
  it("All keeps every module", () => {
    expect(filterByShelf(mods, null)).toHaveLength(3);
  });
  it("a category keeps only its modules", () => {
    expect(filterByShelf(mods, "money").map((m) => m.id)).toEqual(["a", "c"]);
  });
});

describe("functions label", () => {
  it("is singular for one", () => {
    expect(functionsLabel(1)).toBe("1 function active");
  });
  it("is plural otherwise", () => {
    expect(functionsLabel(2)).toBe("2 functions active");
    expect(functionsLabel(12)).toBe("12 functions active");
  });
  it("is left out for none", () => {
    expect(functionsLabel(0)).toBeNull();
  });
  it("counts what a module adds", () => {
    expect(functionCount({ adds: ["x", "y"] })).toBe(2);
  });
});
