/**
 * One ranking (the core's rule 7): every task is ranked by the same Focus
 * rules, and a module moves a task only through a declared function's
 * `rankSignals` (School's grade weight, Stats' lift). Off, it moves nothing.
 */
import fs from "node:fs";
import path from "node:path";

import { MODULES } from "@/modules";
import { FUNCTIONS, liveFunctionsOf } from "@/modules/functions";
import { contributionsFor } from "@/modules/hooks";

jest.mock("@/lib/prisma", () => ({ prisma: {} }));

const ROOT = path.resolve(__dirname, "../../..");
/** Where Focus ranks: no module and no module's source may be named here. */
const RANKING = ["src/lib/sigwald/rank-stage1.ts", "src/lib/sigwald/focus-queue-core.ts"];

it("lets only the declared ranking functions move a task", () => {
  const ranking = FUNCTIONS.filter((f) => f.hooks.includes("rankSignals")).map((f) => f.id);
  expect(ranking.sort()).toEqual(["courses.grade-rank", "ladder.lift"]);
});

it("asks no module's ranking while it's off", () => {
  const none = liveFunctionsOf(MODULES.map((m) => ({ id: m.id, on: false })));
  for (const m of MODULES) expect(contributionsFor(m.id, none).rankSignals).toBeUndefined();
});

it("never branches on a module or its sources where Focus ranks", () => {
  const names = [
    ...MODULES.map((m) => m.id),
    ...FUNCTIONS.flatMap((f) => f.owns?.sources ?? []),
  ];
  for (const file of RANKING) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const name of names) expect(text).not.toMatch(new RegExp(`["'\`]${name}["'\`]`));
  }
});
