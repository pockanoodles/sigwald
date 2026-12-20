import { useMemo } from "react";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { ssrSafeJsonStorage } from "@/lib/storage/ssr-safe-json-storage";

import { labelOf, moduleById, resolveModuleStates } from "@/modules";
import { liveFunctionsOf } from "@/modules/functions";
import type {
  FunctionId,
  ModuleId,
  ModuleListing,
  ModuleManifest,
  ModuleState,
} from "@/modules/types";

/**
 * Which modules this person has on, for the rail, the top bar, ⌘K and the
 * catalog. Cached in localStorage so the rail draws the right modules on first
 * paint, then refreshed from the server.
 *
 * `known` stays false until there's a real answer (the cache or the server),
 * and nothing that decides on it — the rail's module list, a module's gate —
 * draws before then. Guessing from the defaults would flash "Courses is off"
 * at someone who has it on.
 */
interface ModulesStore {
  states: ModuleState[];
  known: boolean;
  fetchedAt: number | null;
  error: string | null;
  /** Throttled to once a minute unless forced; navigation calls it freely. */
  load: (opts?: { force?: boolean }) => Promise<void>;
  /** Turns a module on or off now, and puts it back if the server refuses. */
  setOn: (id: ModuleId, on: boolean) => Promise<boolean>;
  /** Puts every module in this order now, and puts it back if the server refuses. */
  reorder: (ids: ModuleId[]) => Promise<boolean>;
  /** Sets what they call a module (null for its own name); false if the server refused. */
  setNickname: (id: ModuleId, nickname: string | null) => Promise<boolean>;
  /** Turns one switch inside a module on or off now, and puts it back if the server refuses. */
  setFunction: (id: ModuleId, fn: FunctionId, on: boolean) => Promise<boolean>;
}

const FRESH_MS = 60_000;

async function patchModule(
  id: ModuleId,
  change: {
    on?: boolean;
    nickname?: string | null;
    functions?: Partial<Record<FunctionId, boolean>>;
  }
): Promise<ModuleState[]> {
  const res = await fetch(`/api/modules/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!res.ok) throw new Error(`Couldn't change ${id} (${res.status})`);
  return statesFrom(await res.json());
}

/** What the server holds now. */
async function fetchStates(): Promise<ModuleState[]> {
  const res = await fetch("/api/modules");
  if (!res.ok) throw new Error(`Modules failed to load (${res.status})`);
  return statesFrom(await res.json());
}

async function putOrder(ids: ModuleId[]): Promise<ModuleState[]> {
  const res = await fetch("/api/modules/order", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error(`Couldn't reorder (${res.status})`);
  return statesFrom(await res.json());
}

/**
 * Reorders in flight: they go out one at a time (`chain`), only the latest
 * one's answer is drawn, and `confirmed` is the last state the server gave
 * back while any are pending: the fallback when a failed reorder can't ask
 * the server for the real state.
 */
const reorders: {
  chain: Promise<unknown>;
  latest: number;
  pending: number;
  confirmed: ModuleState[] | null;
} = { chain: Promise.resolve(), latest: 0, pending: 0, confirmed: null };

/** Flips in flight per switch (`<module>:<function>`), like `reorders`. */
const switches = new Map<string, { chain: Promise<unknown>; latest: number }>();

/**
 * Folds a server answer into `reorders.confirmed`, taking only what that
 * answer speaks for: a reorder owns the order, a toggle or rename owns on/off
 * and the nickname. Either can create a module's row, so `saved` only grows.
 * A late answer then can't undo a newer one of the other kind.
 */
function confirm(answer: ModuleState[], owns: "order" | "settings") {
  const was = reorders.confirmed;
  if (!was) return;
  const by = new Map(answer.map((s) => [s.id, s]));
  reorders.confirmed = was
    .map((s) => {
      const a = by.get(s.id);
      if (!a) return s;
      const saved = s.saved || a.saved;
      return owns === "order"
        ? { ...s, position: a.position, saved }
        : { ...s, on: a.on, nickname: a.nickname, functionsOff: a.functionsOff, saved };
    })
    .sort((a, b) => a.position - b.position);
}

/** The server's answer as states. Only the modules it says they've saved become rows, so `saved` survives. */
function statesFrom(body: { modules: ModuleListing[] }): ModuleState[] {
  return resolveModuleStates(
    body.modules
      .filter((m) => m.saved)
      .map((m) => ({
        moduleId: m.id,
        enabled: m.on,
        position: m.position,
        nickname: m.nickname,
        functionsOff: m.functionsOff,
      }))
  );
}

export const useModulesStore = create<ModulesStore>()(
  persist(
    (set, get) => ({
      states: resolveModuleStates([]),
      known: false,
      fetchedAt: null,
      error: null,

      load: async (opts) => {
        const { fetchedAt } = get();
        if (!opts?.force && fetchedAt && Date.now() - fetchedAt < FRESH_MS) {
          return;
        }
        set({ fetchedAt: Date.now() });
        try {
          const res = await fetch("/api/modules");
          if (!res.ok)
            throw new Error(`Modules failed to load (${res.status})`);
          set({
            states: statesFrom(await res.json()),
            known: true,
            error: null,
          });
        } catch (e) {
          set({
            fetchedAt: null,
            error: e instanceof Error ? e.message : "Modules failed to load",
          });
        }
      },

      setOn: async (id, on) => {
        const before = get().states;
        set({
          states: before.map((s) => (s.id === id ? { ...s, on } : s)),
        });
        try {
          const states = await patchModule(id, { on });
          confirm(states, "settings");
          set({ states, known: true });
          return true;
        } catch (e) {
          // Only this module's switch goes back: the rest may have moved
          // since (a drag), and the server refused nothing else.
          const was = before.find((s) => s.id === id)?.on ?? !on;
          const revert = (list: ModuleState[]) =>
            list.map((s) => (s.id === id ? { ...s, on: was } : s));
          if (reorders.confirmed) reorders.confirmed = revert(reorders.confirmed);
          set({
            states: revert(get().states),
            error: e instanceof Error ? e.message : "Couldn't change module",
          });
          return false;
        }
      },

      reorder: async (ids) => {
        // Drags can land faster than the server answers. Each order goes out
        // only after the one before it has settled, so the server ends on the
        // last one sent. A failure redraws what the server holds, so neither an
        // earlier unsaved drag nor a refused toggle survives in the UI or the
        // cache; offline, it falls back to the last state the server gave.
        if (reorders.pending === 0) reorders.confirmed = get().states;
        const mine = ++reorders.latest;
        reorders.pending++;
        const before = get().states;
        set({
          states: ids.map((id, position) => ({
            ...(before.find((s) => s.id === id) as ModuleState),
            position,
          })),
        });
        const sent = reorders.chain.then(() => putOrder(ids));
        reorders.chain = sent.catch(() => undefined);
        try {
          const states = await sent;
          confirm(states, "order");
          if (mine === reorders.latest) set({ states, known: true });
          return true;
        } catch (e) {
          const error = e instanceof Error ? e.message : "Couldn't reorder";
          if (mine !== reorders.latest) return false;
          const fallback = reorders.confirmed;
          let states: ModuleState[] | null = null;
          try {
            states = await fetchStates();
          } catch {
            states = fallback;
          }
          if (mine === reorders.latest && states) set({ states, error, known: true });
          return false;
        } finally {
          reorders.pending--;
          if (reorders.pending === 0) reorders.confirmed = null;
        }
      },

      setFunction: async (id, fn, on) => {
        const flip = (list: ModuleState[], to: boolean) =>
          list.map((s) =>
            s.id === id
              ? {
                  ...s,
                  functionsOff: to
                    ? s.functionsOff.filter((f) => f !== fn)
                    : [...s.functionsOff.filter((f) => f !== fn), fn],
                }
              : s
          );
        set({ states: flip(get().states, on) });
        // Flips of one switch go out one at a time, so the server ends on the
        // last one sent, and only the latest one's answer is drawn: an older
        // answer arriving late can't put the switch back.
        const key = `${id}:${fn}`;
        const line = switches.get(key) ?? { chain: Promise.resolve(), latest: 0 };
        switches.set(key, line);
        const mine = ++line.latest;
        const sent = line.chain.then(() =>
          patchModule(id, { functions: { [fn]: on } })
        );
        line.chain = sent.catch(() => undefined);
        try {
          const states = await sent;
          confirm(states, "settings");
          if (mine !== line.latest) return true;
          // Take only this switch from the answer: a flip of another switch
          // may still be in flight, and the answer predates it.
          const held = states.find((s) => s.id === id)?.functionsOff.includes(fn);
          set({ states: flip(get().states, held === undefined ? on : !held), known: true });
          return true;
        } catch (e) {
          if (mine !== line.latest) return false;
          // Only this switch goes back, to what the server holds (an earlier
          // flip may have failed too); offline, to the opposite of this flip.
          let back = !on;
          try {
            const held = (await fetchStates())
              .find((s) => s.id === id)
              ?.functionsOff.includes(fn);
            if (held !== undefined) back = !held;
          } catch {
            // keep !on
          }
          if (mine !== line.latest) return false;
          if (reorders.confirmed) reorders.confirmed = flip(reorders.confirmed, back);
          set({
            states: flip(get().states, back),
            error: e instanceof Error ? e.message : "Couldn't change that",
          });
          return false;
        }
      },

      setNickname: async (id, nickname) => {
        try {
          const states = await patchModule(id, { nickname });
          confirm(states, "settings");
          set({ states, known: true });
          return true;
        } catch (e) {
          set({ error: e instanceof Error ? e.message : "Couldn't rename" });
          return false;
        }
      },
    }),
    {
      name: "modules-store",
      storage: ssrSafeJsonStorage,
      partialize: (state) => ({ states: state.states }),
      // A cache from an earlier visit is a real answer; the defaults aren't.
      // It goes back through resolveModuleStates so a module this build no
      // longer ships drops out and a new one appears at its default.
      merge: (persisted, current) => {
        const cached = (persisted as { states?: ModuleState[] } | undefined)
          ?.states;
        if (!Array.isArray(cached)) return current;
        return {
          ...current,
          known: true,
          // A cache from before `saved` existed has none: keep its rows so the
          // rail doesn't flash empty; the server's answer corrects it.
          states: resolveModuleStates(
            cached
              .filter((s) => s.saved !== false)
              .map((s) => ({
                moduleId: s.id,
                enabled: s.on,
                position: s.position,
                nickname: s.nickname,
                functionsOff: s.functionsOff,
              }))
          ),
        };
      },
    }
  )
);

/** The modules this person has on, in rail order. Empty until it's known. */
export function useOnModules(): ModuleManifest[] {
  const states = useModulesStore((s) => s.states);
  const known = useModulesStore((s) => s.known);
  return useMemo(
    () =>
      known ? states.filter((s) => s.on).map((s) => moduleById(s.id)) : [],
    [states, known]
  );
}

/**
 * Every function that's live for this person (the client's side of the gate,
 * src/modules/gate.ts), or null until it's known.
 */
export function useLiveFunctions(): ReadonlySet<FunctionId> | null {
  const states = useModulesStore((s) => s.states);
  const known = useModulesStore((s) => s.known);
  return useMemo(() => (known ? liveFunctionsOf(states) : null), [states, known]);
}

/** Whether a module is on: true or false once known, null before. */
export function useModuleOn(id: ModuleId): boolean | null {
  const known = useModulesStore((s) => s.known);
  const on = useModulesStore(
    (s) => s.states.find((m) => m.id === id)?.on ?? false
  );
  return known ? on : null;
}

/**
 * What this person calls each module (their nickname, else its short name),
 * for the rail, top bar, bottom bar and ⌘K.
 */
export function useModuleLabel(): (m: ModuleManifest) => string {
  const states = useModulesStore((s) => s.states);
  return useMemo(() => {
    const nicknames = new Map(states.map((s) => [s.id, s.nickname]));
    return (m: ModuleManifest) => labelOf(m, nicknames.get(m.id));
  }, [states]);
}
