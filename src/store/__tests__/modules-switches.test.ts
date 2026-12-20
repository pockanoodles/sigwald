/**
 * A switch inside a module survives a reload from the cache, and two flips of
 * one switch can't land out of order: the server ends on the last one sent,
 * and a late answer never puts the switch back.
 */
import { resolveModuleStates } from "@/modules";
import type { FunctionId, ModuleId, ModuleState } from "@/modules/types";
import { useModulesStore } from "@/store/modules";

const FN: FunctionId = "work.calendar";
type Row = {
  id: ModuleId; on: boolean; saved: boolean; position: number; nickname: null;
  functionsOff: FunctionId[];
};
type Call = { method: string; body: { functions?: Record<string, boolean> }; settle: (ok: boolean, modules?: Row[]) => void };

const answer = (off: boolean): Row[] => [
  { id: "work", on: true, saved: true, position: 0, nickname: null, functionsOff: off ? [FN] : [] },
];

let calls: Call[];
const tick = () => new Promise((r) => setTimeout(r, 0));
const store = () => useModulesStore.getState();
const isOff = () => store().states.find((s) => s.id === "work")?.functionsOff.includes(FN);
const patches = () => calls.filter((c) => c.method === "PATCH");

beforeEach(() => {
  calls = [];
  useModulesStore.setState({
    states: resolveModuleStates([{ moduleId: "work", enabled: true, position: 0, nickname: null }]),
    known: true,
  });
  global.fetch = jest.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise((resolve) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        calls.push({
          method: init?.method ?? "GET",
          body,
          settle: (ok, modules) =>
            resolve({
              ok,
              status: ok ? 200 : 500,
              json: async () => ({ modules: modules ?? [] }),
            } as Response),
        });
      })
  ) as typeof fetch;
});

describe("function switches", () => {
  it("keeps a switch off when the cache is read back", () => {
    const merge = useModulesStore.persist.getOptions().merge!;
    const cached: ModuleState[] = resolveModuleStates([
      { moduleId: "work", enabled: true, position: 0, nickname: null, functionsOff: [FN] },
    ]);
    const merged = merge({ states: cached }, store()) as ReturnType<typeof store>;
    expect(merged.states.find((s) => s.id === "work")?.functionsOff).toEqual([FN]);
  });

  it("sends flips of one switch one at a time and ignores a late answer", async () => {
    const off = store().setFunction("work", FN, false);
    const on = store().setFunction("work", FN, true);
    await tick();
    expect(patches()).toHaveLength(1); // the second waits for the first
    patches()[0].settle(true, answer(true));
    await off;
    await tick();
    expect(isOff()).toBe(false); // the older answer doesn't put it back off
    expect(patches()).toHaveLength(2);
    expect(patches()[1].body.functions).toEqual({ [FN]: true });
    patches()[1].settle(true, answer(false));
    await on;
    expect(isOff()).toBe(false);
  });

  it("after a failed flip, draws what the server holds", async () => {
    const off = store().setFunction("work", FN, false);
    const on = store().setFunction("work", FN, true);
    await tick();
    patches()[0].settle(false); // never saved: the server still has it on
    await off;
    await tick();
    patches()[1].settle(false);
    await tick();
    calls.find((c) => c.method === "GET")!.settle(true, answer(false));
    await on;
    expect(isOff()).toBe(false);
  });
});
