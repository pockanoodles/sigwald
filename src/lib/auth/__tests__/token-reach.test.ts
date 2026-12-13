/**
 * Everything an API token can reach, as one list. Every other route is
 * session-only (TypeScript makes each call to authenticateRequest name its
 * policy), so opening a route to tokens means adding it here on purpose.
 *
 * Today's list is what ops calls (ops/connectors/sigwald_client.py), each
 * under the narrowest scope that covers it.
 */
import fs from "node:fs";
import path from "node:path";

import { isScope } from "@/lib/auth/scopes";

const REACHABLE = [
  "src/app/api/sigwald/activity/route.ts GET school:read",
  "src/app/api/sigwald/canvas/route.ts GET school:read",
  "src/app/api/sigwald/code/days/route.ts PUT code:write",
  "src/app/api/sigwald/corrections/route.ts DELETE school:write",
  "src/app/api/sigwald/corrections/route.ts GET school:read",
  "src/app/api/sigwald/corrections/route.ts POST school:write",
  "src/app/api/sigwald/courses/route.ts GET school:read",
  "src/app/api/sigwald/focus/attention/route.ts GET tasks:read",
  "src/app/api/sigwald/focus/queue/route.ts GET tasks:read",
  "src/app/api/sigwald/goals/plans/route.ts PUT goals:write",
  "src/app/api/sigwald/goals/project/route.ts POST goals:write",
  "src/app/api/sigwald/grades/route.ts GET school:read",
  "src/app/api/sigwald/health/route.ts GET health:read",
  "src/app/api/sigwald/intake/route.ts PUT intake:submit",
  "src/app/api/sigwald/materials/[id]/file/route.ts GET school:read",
  "src/app/api/sigwald/materials/[id]/route.ts GET school:read",
  "src/app/api/sigwald/materials/files/route.ts GET school:read",
  "src/app/api/sigwald/news/route.ts GET school:read",
  "src/app/api/sigwald/progress/by-source/route.ts GET progress:read",
  "src/app/api/sigwald/schedule/route.ts GET school:read",
  "src/app/api/sigwald/schedule/route.ts PUT school:write",
  "src/app/api/sigwald/xp/route.ts GET progress:read",
  "src/app/api/tasks/[id]/route.ts GET tasks:read",
  "src/app/api/tasks/[id]/route.ts PUT tasks:write",
  "src/app/api/tasks/route.ts GET tasks:read",
  "src/app/api/tasks/route.ts POST tasks:write",
  "src/lib/sigwald/focus-interaction.ts handleSigwaldFocusInteraction tasks:write",
  "src/modules/inbox/routes.ts receiveWithToken inbox:write",
  "src/modules/work/routes.ts getSourceShifts work:read",
  "src/modules/work/routes.ts putContactRoster work:write",
  "src/modules/work/routes.ts putShiftWeek work:write",
  "src/modules/work/routes.ts updateShift work:write",
];

const ROOT = path.resolve(__dirname, "../../../..");

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sources(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** A scoped policy handed to authenticateRequest or a module's authorize. */
const POLICY =
  /(?:authenticateRequest|authorize)\([^)]*?\{\s*scope:\s*"([^"]+)",?\s*\}/g;

/** `<file> <exported function> <scope>` for every scoped policy in src. */
function scoped(): string[] {
  const found: string[] = [];
  for (const file of sources(path.join(ROOT, "src"))) {
    const text = fs.readFileSync(file, "utf8");
    if (!/scope:\s*"/.test(text)) continue;
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    const heads = [...text.matchAll(/^export (?:async )?function (\w+)/gm)];
    heads.forEach((head, i) => {
      const end = heads[i + 1]?.index ?? text.length;
      const body = text.slice(head.index, end);
      for (const m of body.matchAll(POLICY)) {
        found.push(`${rel} ${head[1]} ${m[1]}`);
      }
    });
  }
  return found.sort();
}

describe("what a token can reach", () => {
  const found = scoped();

  it("is exactly the list above", () => {
    expect(found).toEqual([...REACHABLE].sort());
  });

  it("names only scopes that exist", () => {
    for (const line of found) {
      expect(isScope(line.split(" ")[2])).toBe(true);
    }
  });
});
