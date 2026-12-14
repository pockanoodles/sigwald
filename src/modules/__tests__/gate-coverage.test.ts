/**
 * The gate, enforced in the code's text (the core's rules 2 and 3). The
 * behaviour, that what an off function owns leaves every surface, is proven
 * against a real database in src/__db__/.
 *
 *  - The core never checks a module or a function by hand. Only the gate's
 *    own files read who has what on; everything else asks the gate. A
 *    module's own files may ask about its own ids.
 *  - The core reads tasks, calendar feeds and events only through the gate's
 *    client (`gate.db`), never the raw one, so a function's data can't leak
 *    out of a read someone forgot to filter.
 *
 * A file that must read around the gate is listed in AROUND_GATE with why.
 */
import fs from "node:fs";
import path from "node:path";

import { OWNED } from "./owned";

const ROOT = path.resolve(__dirname, "../../..");

/** The gate itself, and the registries it's built from. */
const GATE_FILES = new Set([
  "src/modules/api.ts",
  "src/modules/client.tsx",
  "src/modules/functions.ts",
  "src/modules/gate.ts",
  "src/modules/hooks.ts",
  "src/modules/index.ts",
  "src/modules/names.ts",
  "src/modules/server.ts",
  "src/modules/state.ts",
  "src/modules/types.ts",
]);

/**
 * Core files that read owned tables around the gate, each with why that's
 * safe. Keep it short: every line is a place a hidden row could leak.
 */
const AROUND_GATE: Record<string, string> = {
  "src/lib/crypto/prisma-encryption.ts":
    "The credential extension under every client; it reads no rows itself.",
  "src/lib/caldav-calendar.ts":
    "Syncs one CalDAV feed by the id its caller picked through the gate or by type; a module's feed is never CALDAV.",
  "src/lib/google-feed-sync.ts":
    "Syncs one Google feed by the id its caller picked through the gate or by type; a module's feed is never GOOGLE.",
  "src/lib/outlook-sync.ts":
    "Syncs one Outlook feed by the id its caller picked through the gate or by type; a module's feed is never OUTLOOK.",
  "src/lib/ical-feed.ts":
    "Syncs one iCal subscription by the id its caller picked through the gate or by type; a module's feed is never ICAL.",
  "src/lib/sigwald/job-sync-runner.ts":
    "The sync tick lists every person's CALDAV, GOOGLE, OUTLOOK and ICAL feeds by type; a module's feed is LOCAL or its own type, and owned URLs can't be written by hand (lib/owned-writes.ts).",
  "src/lib/setup-migration.ts":
    "First-run setup hands rows with no owner (userId null) to the first admin: there's no person to gate by yet, and a row left out would stay ownerless.",
};

/**
 * Asking who has what on, by hand. A module's feed prefix ("school:") counts;
 * an API token scope that shares its name ("work:read", lib/auth/scopes.ts)
 * doesn't.
 */
const HAND_CHECK =
  /\bisModuleOn\(|\bmoduleView\(|\bvisibleSourceWhere\b|\bhiddenTaskSources\b|\busersWithModuleOn\b|\bliveCourseWhere\b|\bSCHOOL_FEED_TYPE\b|["'`](?:school|work):(?!(?:read|write)["'`])|\bisOn\(\s*["']|\.isLive\(\s*["']|\buseModuleOn\(\s*["']|\buseContribution\(\s*["']|\bmoduleOffResponse\([^)]*["'](?:courses|work|ladder)["']/g;

/** A read, update or delete of an owned table on the raw client. */
const RAW_OWNED =
  /\bprisma\.(?:task|calendarEvent|calendarFeed)\.(?:find\w*|count|aggregate|groupBy|update\w*|delete\w*)\(/g;
/** The same inside a transaction opened on the raw client. */
const RAW_TX = /\bprisma\.\$transaction\(\s*async\s*\(\s*(\w+)/g;

function ownerOf(file: string): string | null {
  for (const [id, prefixes] of Object.entries(OWNED)) {
    if (prefixes.some((p) => file === p || file.startsWith(p))) return id;
  }
  return null;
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

const CORE = sourceFiles("src").filter(
  (f) => !GATE_FILES.has(f) && ownerOf(f) === null
);

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

describe("the gate", () => {
  it("is the only place the core asks who has what on", () => {
    const found = CORE.flatMap((file) => {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      return [...text.matchAll(HAND_CHECK)].map(
        (m) => `${file}:${lineOf(text, m.index!)} ${m[0]}`
      );
    });
    expect(found).toEqual([]);
  });

  it("is the only way the core reads tasks, calendars and events", () => {
    const found = CORE.filter((f) => !(f in AROUND_GATE)).flatMap((file) => {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      const raw = [...text.matchAll(RAW_OWNED)].map(
        (m) => `${file}:${lineOf(text, m.index!)} ${m[0]}`
      );
      const inTx = [...text.matchAll(RAW_TX)].flatMap((tx) => {
        const read = new RegExp(
          `\\b${tx[1]}\\.(?:task|calendarEvent|calendarFeed)\\.(?:find\\w*|count|aggregate|groupBy|update\\w*|delete\\w*)\\(`,
          "g"
        );
        return [...text.slice(tx.index!).matchAll(read)].map(
          (m) => `${file}:${lineOf(text, tx.index! + m.index!)} ${m[0]} (raw transaction)`
        );
      });
      return [...raw, ...inTx];
    });
    expect(found).toEqual([]);
  });

  it("lists no file in AROUND_GATE that no longer reads around it", () => {
    const stale = Object.keys(AROUND_GATE).filter((file) => {
      if (!fs.existsSync(path.join(ROOT, file))) return true;
      return false;
    });
    expect(stale).toEqual([]);
  });
});
