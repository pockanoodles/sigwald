/**
 * Two drags can land before the server answers the first. The server must end
 * on the last order sent, and a failed reorder must draw (and cache) a state
 * the server really holds: never an earlier unsaved drag, a refused toggle, or
 * a stale answer from before a toggle that saved.
 */
import { resolveModuleStates } from "@/modules";
import type { ModuleId } from "@/modules/types";
import { useModulesStore } from "@/store/modules";

const START: ModuleId[] = ["ladder", "work", "courses"];

type Row = { id: ModuleId; on: boolean; saved: boolean; position: number; nickname: null };
type Call = { method: string; ids?: ModuleId[]; settle: (ok: boolean, modules?: Row[]) => void };

const row = (id: ModuleId, position: number, on = true, saved = true): Row => ({
  id, on, saved, position, nickname: null,
});
const rows = (ids: ModuleId[], off: ModuleId[] = []) =>
  ids.map((id, i) => row(id, i, !off.includes(id)));

let calls: Call[];
const tick = () => new Promise((r) => setTimeout(r, 0));
const store = () => useModulesStore.getState();
const order = () => store().states.map((s) => s.id);
const isOn = (id: ModuleId) => store().states.find((s) => s.id === id)?.on;
const puts = () => calls.filter((c) => c.method === "PUT");
const gets = () => calls.filter((c) => c.method === "GET");

function start(off: ModuleId[] = [], saved = true) {
  useModulesStore.setState({
    states: resolveModuleStates(
      saved
        ? START.map((moduleId, position) => ({
            moduleId,
            enabled: !off.includes(moduleId),
            position,
            nickname: null,
          }))
        : []
    ),
    known: true,
  });
}

beforeEach(() => {
  calls = [];
  global.fetch = jest.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise((resolve) => {
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        calls.push({
          method,
          ids: body.ids,
          settle: (ok, modules) =>
            resolve({
              ok,
              status: ok ? 200 : 500,
              json: async () => ({ modules: modules ?? rows(body.ids ?? START) }),
            } as Response),
        });
      })
  ) as typeof fetch;
});

describe("reorder", () => {
  it("sends one at a time and ends on the last order", async () => {
    start();
    const first = store().reorder(["work", "ladder", "courses"]);
    const second = store().reorder(["courses", "work", "ladder"]);
    expect(order()).toEqual(["courses", "work", "ladder"]);
    await tick();
    expect(puts()).toHaveLength(1); // the second waits for the first
    puts()[0].settle(true);
    await tick();
    puts()[1].settle(true);
    await Promise.all([first, second]);
    expect(puts().map((c) => c.ids?.[0])).toEqual(["work", "courses"]);
    expect(order()).toEqual(["courses", "work", "ladder"]);
  });

  it("draws what the server holds after a failure", async () => {
    start();
    const first = store().reorder(["work", "ladder", "courses"]);
    const second = store().reorder(["courses", "work", "ladder"]);
    await tick();
    puts()[0].settle(false);
    await tick();
    puts()[1].settle(false);
    await tick();
    gets()[0].settle(true, rows(START));
    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(order()).toEqual(START);
  });

  it("falls back to the saved order when the server can't be asked", async () => {
    start();
    const first = store().reorder(["work", "ladder", "courses"]);
    const second = store().reorder(["courses", "work", "ladder"]);
    await tick();
    puts()[0].settle(true);
    await tick();
    puts()[1].settle(false);
    await tick();
    gets()[0].settle(false);
    expect(await first).toBe(true);
    expect(await second).toBe(false);
    expect(order()).toEqual(["work", "ladder", "courses"]);
  });

  it("a late reorder answer doesn't undo a toggle the server saved", async () => {
    start(["work"]);
    const a = store().reorder(["work", "ladder", "courses"]);
    await tick();
    const turnOn = store().setOn("work", true);
    await tick();
    calls[1].settle(true, rows(START)); // the toggle answers first: Work on
    await turnOn;
    const b = store().reorder(["courses", "work", "ladder"]);
    puts()[0].settle(true, rows(["work", "ladder", "courses"], ["work"])); // stale
    await a;
    await tick();
    puts()[1].settle(false);
    await tick();
    gets()[0].settle(true, rows(["work", "ladder", "courses"]));
    expect(await b).toBe(false);
    expect(order()).toEqual(["work", "ladder", "courses"]);
    expect(isOn("work")).toBe(true);
  });

  it("a refused toggle doesn't come back with a failed reorder, even offline", async () => {
    start(["work"]);
    const turnOn = store().setOn("work", true);
    const a = store().reorder(["work", "ladder", "courses"]);
    const b = store().reorder(["courses", "work", "ladder"]);
    calls[0].settle(false); // the toggle is refused
    await turnOn;
    await tick();
    puts()[0].settle(true, rows(["work", "ladder", "courses"], ["work"]));
    await tick();
    puts()[1].settle(false);
    await tick();
    gets()[0].settle(false);
    await Promise.all([a, b]);
    expect(order()).toEqual(["work", "ladder", "courses"]);
    expect(isOn("work")).toBe(false);
  });

  it("keeps rows the first reorder created when a later one fails offline", async () => {
    start([], false);
    expect(store().states.every((s) => s.saved === false)).toBe(true);
    const a = store().reorder(["work", "ladder", "courses"]);
    const b = store().reorder(["courses", "work", "ladder"]);
    await tick();
    puts()[0].settle(true);
    await tick();
    puts()[1].settle(false);
    await tick();
    gets()[0].settle(false);
    await Promise.all([a, b]);
    expect(order()).toEqual(["work", "ladder", "courses"]);
    expect(store().states.every((s) => s.saved !== false)).toBe(true);
  });

  it("offline, a late reorder answer still doesn't undo a toggle that saved", async () => {
    start(["work"]);
    const a = store().reorder(["work", "ladder", "courses"]);
    await tick();
    const turnOn = store().setOn("work", true);
    await tick();
    calls[1].settle(true, rows(START)); // the toggle saves: Work on
    await turnOn;
    const b = store().reorder(["courses", "work", "ladder"]);
    puts()[0].settle(true, rows(["work", "ladder", "courses"], ["work"])); // stale
    await a;
    await tick();
    puts()[1].settle(false);
    await tick();
    gets()[0].settle(false);
    expect(await b).toBe(false);
    expect(order()).toEqual(["work", "ladder", "courses"]);
    expect(isOn("work")).toBe(true);
  });

  it("a refused toggle puts back only its switch, not an older order", async () => {
    start(["work"]);
    const turnOn = store().setOn("work", true);
    const a = store().reorder(["work", "ladder", "courses"]);
    await tick();
    puts()[0].settle(true, rows(["work", "ladder", "courses"], ["work"]));
    await a;
    calls[0].settle(false); // the toggle is refused after the drag saved
    await turnOn;
    expect(order()).toEqual(["work", "ladder", "courses"]);
    expect(isOn("work")).toBe(false);
  });
});
