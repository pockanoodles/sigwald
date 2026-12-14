/**
 * Two drags can land before the server answers the first. The order the
 * server ends on, and the order drawn after a failure, must both be real:
 * a failed reorder goes back to what the server last confirmed, never to a
 * snapshot that holds an earlier unsaved drag.
 */
import { resolveModuleStates } from "@/modules";
import type { ModuleId } from "@/modules/types";
import { useModulesStore } from "@/store/modules";

const START: ModuleId[] = ["ladder", "work", "courses"];

function listing(ids: ModuleId[]) {
  return {
    modules: ids.map((id, position) => ({
      id,
      on: true,
      saved: true,
      position,
      nickname: null,
    })),
  };
}

function order() {
  return useModulesStore.getState().states.map((s) => s.id);
}

type Pending = { ids: ModuleId[]; settle: (ok: boolean) => void };

describe("reorder", () => {
  let sent: Pending[];

  beforeEach(() => {
    sent = [];
    useModulesStore.setState({
      states: resolveModuleStates(
        START.map((moduleId, position) => ({
          moduleId,
          enabled: true,
          position,
          nickname: null,
        }))
      ),
      known: true,
    });
    global.fetch = jest.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise((resolve) => {
          const ids = JSON.parse(String(init?.body)).ids as ModuleId[];
          sent.push({
            ids,
            settle: (ok) =>
              resolve({
                ok,
                status: ok ? 200 : 500,
                json: async () => listing(ids),
              } as Response),
          });
        })
    ) as typeof fetch;
  });

  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("goes back to the saved order when two overlapping reorders both fail", async () => {
    const first = useModulesStore.getState().reorder(["work", "ladder", "courses"]);
    const second = useModulesStore.getState().reorder(["courses", "work", "ladder"]);
    expect(order()).toEqual(["courses", "work", "ladder"]);

    await tick();
    expect(sent).toHaveLength(1); // the second waits for the first
    sent[0].settle(false);
    await tick();
    sent[1].settle(false);

    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(order()).toEqual(START);
  });

  it("keeps the first order when it saves and the second fails", async () => {
    const first = useModulesStore.getState().reorder(["work", "ladder", "courses"]);
    const second = useModulesStore.getState().reorder(["courses", "work", "ladder"]);
    await tick();
    sent[0].settle(true);
    await tick();
    sent[1].settle(false);

    expect(await first).toBe(true);
    expect(await second).toBe(false);
    expect(order()).toEqual(["work", "ladder", "courses"]);
  });

  it("sends in order and ends on the last one", async () => {
    const first = useModulesStore.getState().reorder(["work", "ladder", "courses"]);
    const second = useModulesStore.getState().reorder(["courses", "work", "ladder"]);
    await tick();
    sent[0].settle(true);
    await tick();
    sent[1].settle(true);
    await Promise.all([first, second]);

    expect(sent.map((p) => p.ids[0])).toEqual(["work", "courses"]);
    expect(order()).toEqual(["courses", "work", "ladder"]);
  });
});

describe("reorder after a toggle", () => {
  it("a late reorder answer doesn't undo a toggle the server already saved", async () => {
    useModulesStore.setState({
      states: resolveModuleStates(
        START.map((moduleId, position) => ({
          moduleId,
          enabled: moduleId !== "work",
          position,
          nickname: null,
        }))
      ),
      known: true,
    });
    const queue: { url: string; body: string; settle: (r: unknown) => void }[] = [];
    global.fetch = jest.fn(
      (url: RequestInfo | URL, init?: RequestInit) =>
        new Promise((resolve) =>
          queue.push({ url: String(url), body: String(init?.body), settle: (r) => resolve(r as Response) })
        )
    ) as typeof fetch;
    const reply = (ok: boolean, modules: unknown) => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => ({ modules }),
    });
    const row = (id: ModuleId, position: number, on: boolean) => ({
      id, on, saved: true, position, nickname: null,
    });
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const store = useModulesStore.getState();

    const a = store.reorder(["work", "ladder", "courses"]);
    await tick();
    const turnOn = store.setOn("work", true);
    await tick();
    // The toggle answers first, with Work on and the old order.
    queue[1].settle(reply(true, [row("ladder", 0, true), row("work", 1, true), row("courses", 2, true)]));
    await turnOn;
    const b = store.reorder(["courses", "work", "ladder"]);
    // A's answer arrives late, taken before the toggle: Work off.
    queue[0].settle(reply(true, [row("work", 0, false), row("ladder", 1, true), row("courses", 2, true)]));
    await a;
    await tick();
    queue[2].settle(reply(false, []));
    expect(await b).toBe(false);

    const states = useModulesStore.getState().states;
    expect(states.map((s) => s.id)).toEqual(["work", "ladder", "courses"]);
    expect(states.find((s) => s.id === "work")?.on).toBe(true);
  });
});
