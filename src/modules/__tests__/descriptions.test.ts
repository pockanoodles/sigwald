/**
 * Every module's description, checked against the code wherever it can be,
 * so the text can't drift from what the module does:
 *
 *  - Function names every slot the module fills in the core and every
 *    background job it runs, and nothing it doesn't.
 *  - Data inputs arrive by a job it runs, a route that exists, or a page.
 *  - Data outputs out of Sigwald: "nothing" holds only if no file it owns
 *    calls anywhere but Sigwald's own API.
 *  - Retained data names tables that exist in the schema.
 */
import fs from "node:fs";
import path from "node:path";

import { MODULES } from "@/modules";

import { OWNED } from "./owned";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/** The keys of one module's entry in a registry, read from its source. */
function registryKeys(file: string, id: string): string[] {
  const text = read(file);
  const start = text.indexOf(`\n  ${id}: {`);
  if (start < 0) return [];
  const end = text.indexOf("\n  },", start);
  const block = text.slice(start, end);
  return [...block.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]);
}

function jobIds(id: string): string[] {
  const text = read("src/modules/server.ts");
  const start = text.indexOf(`\n  ${id}: {`);
  const end = text.indexOf("\n  },", start);
  return [...text.slice(start, end).matchAll(/id: "([^"]+)"/g)].map((m) => m[1]);
}

/** Slots that are plumbing, not something a person sees the module do. */
const PLUMBING = new Set(["jobs", "command", "headingInViews"]);

/** What the module does in code: each slot it fills, and each job by id. */
function hooksInCode(id: string): string[] {
  return [
    ...registryKeys("src/modules/server.ts", id),
    ...registryKeys("src/modules/client.tsx", id),
  ]
    .filter((k) => !PLUMBING.has(k))
    .concat(jobIds(id));
}

function filesUnder(prefix: string): string[] {
  const abs = path.join(ROOT, prefix);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [prefix];
  return fs
    .readdirSync(abs, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"))
    .map((f) => path.join(prefix, f));
}

/**
 * fetch calls with a URL built in a variable, read and found to reach only
 * Sigwald's own API. A new one fails the test until someone reads it and
 * either lists it here or describes where it goes.
 */
const OWN_API = new Set([
  "src/store/ladder.ts: fetch(hex", // hex ? `/api/sigwald/ladder?year=…` : "/api/sigwald/ladder"
  "src/modules/work/store.ts: fetch(url", // send(): the store's /api/sigwald/work routes
]);

/** fetch calls whose first argument isn't one of Sigwald's own paths. */
function outboundCalls(id: string): string[] {
  return OWNED[id].flatMap(filesUnder).flatMap((file) =>
    [...read(file).matchAll(/\bfetch\(\s*([^,)\s]+)/g)]
      .filter((m) => !/^[`'"]\//.test(m[1]))
      .map((m) => `${file}: fetch(${m[1]}`)
      .filter((call) => !OWN_API.has(call))
  );
}

const MODELS = new Set(
  [...read("prisma/schema.prisma").matchAll(/^model (\w+) \{/gm)].map((m) => m[1])
);

describe.each(MODULES.map((m) => [m.id, m] as const))("%s's description", (id, m) => {
  const d = m.description;

  it("fills every section", () => {
    expect(d.synopsis.trim()).not.toBe("");
    expect(d.functions.length).toBeGreaterThan(0);
    expect(d.inputs.length).toBeGreaterThan(0);
    expect(d.outputs.inside.length).toBeGreaterThan(0);
    expect(d.retained.on.stored.length).toBeGreaterThan(0);
    expect(d.retained.off.kept.length).toBeGreaterThan(0);
    expect(d.retained.off.stops.length).toBeGreaterThan(0);
  });

  it("names exactly what it does in code under Function", () => {
    const described = d.functions.flatMap((f) => f.hooks).sort();
    expect(described).toEqual([...new Set(hooksInCode(id))].sort());
  });

  it("takes data in only by jobs it runs, routes that exist, or its page", () => {
    const jobs = jobIds(id);
    for (const input of d.inputs) {
      if (input.via === "you") continue;
      if ("job" in input.via) {
        expect(jobs).toContain(input.via.job);
      } else {
        expect(fs.existsSync(path.join(ROOT, "src/app", input.via.route, "route.ts"))).toBe(true);
      }
    }
  });

  it("sends out of Sigwald exactly when its code calls out", () => {
    const calls = outboundCalls(id);
    if (d.outputs.outside.length === 0) expect(calls).toEqual([]);
    else expect(calls.length).toBeGreaterThan(0);
  });

  it("keeps its data in tables that exist", () => {
    for (const s of d.retained.on.stored) {
      expect(s.models.length).toBeGreaterThan(0);
      for (const model of s.models) expect(MODELS).toContain(model);
    }
  });
});
