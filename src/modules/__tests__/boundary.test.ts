/**
 * The module boundary, enforced. Code outside a module may reach it only
 * through the registries (src/modules/{index,client,server,hooks}.ts); a
 * module's own route files under src/app belong to it.
 *
 * A coupling that has to exist for a while goes in KNOWN with what removes
 * it, and the list can only shrink: a new coupling fails this test, and so
 * does a listed one that's gone (delete its line).
 */
import fs from "node:fs";
import path from "node:path";

import { OWNED } from "./owned";

const REGISTRIES = new Set([
  "src/modules/index.ts",
  "src/modules/client.tsx",
  "src/modules/server.ts",
  "src/modules/hooks.ts",
]);

/**
 * "<importing file> -> <module>", each with what will remove it. Empty since
 * 2026-10-25: anything added here is a debt, written down with its way out.
 */
const KNOWN = new Set<string>([]);

const ROOT = path.resolve(__dirname, "../../..");
const IMPORT =
  /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function ownerOf(file: string): string | null {
  for (const [id, prefixes] of Object.entries(OWNED)) {
    if (prefixes.some((p) => file === p || file.startsWith(p))) return id;
  }
  return null;
}

function resolve(spec: string, from: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith("."))
    base = path.posix.join(path.posix.dirname(from), spec);
  else return null;
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const candidate = base + ext;
    const full = path.join(ROOT, candidate);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return candidate;
  }
  return base;
}

function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((e) => {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory())
        return e.name === "__tests__" || e.name === "__db__" ? [] : sourceFiles(rel);
      return /\.tsx?$/.test(e.name) ? [rel] : [];
    });
}

function couplings(): Set<string> {
  const found = new Set<string>();
  for (const file of sourceFiles("src")) {
    if (REGISTRIES.has(file)) continue;
    const mine = ownerOf(file);
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const target = resolve(m[1] ?? m[2], file);
      const theirs = target ? ownerOf(target) : null;
      if (theirs && theirs !== mine) found.add(`${file} -> ${theirs}`);
    }
  }
  return found;
}

describe("module boundary", () => {
  const found = couplings();

  it("has no new way into a module except the registries", () => {
    expect([...found].filter((c) => !KNOWN.has(c)).sort()).toEqual([]);
  });

  it("lists no coupling that's already gone (delete its line in KNOWN)", () => {
    expect([...KNOWN].filter((c) => !found.has(c)).sort()).toEqual([]);
  });
});
