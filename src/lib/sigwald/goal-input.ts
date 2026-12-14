/**
 * What a goal made in Sigwald may claim and prove, checked before it's stored:
 * the same declarations the vault sends through pump 7, entered by hand.
 */

import type { Db } from "@/lib/prisma";

import { sourceClaims } from "@/modules";
import { claimPaused } from "@/modules/functions";
import { moduleClaimOptions, moduleProofItems, proofPaused } from "@/modules/hooks";
import type { ClaimOption, FunctionId } from "@/modules/types";

type Live = ReadonlySet<FunctionId>;

/** Task sources a goal can claim whole: the calendars' task lists, then each one a module offers. */
export const SOURCE_CLAIMS: readonly ClaimOption[] = [
  { key: "GOOGLE", label: "Google Tasks", title: "Every task from Google Tasks" },
  { key: "OUTLOOK", label: "Outlook tasks", title: "Every task from Outlook" },
  ...sourceClaims(),
];

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * A goal's claims: whole sources, `project:<id>`, or a claim a module offers
 * (Courses: `course:<Canvas course id>`), each one the user's own. Undefined
 * when the request leaves them alone. A claim whose function is off can't be
 * checked, so it's kept as sent: the goal waits on it (`claimPaused`), and
 * saving a goal never drops a claim just because its module is off.
 */
export async function checkClaims(
  db: Db,
  userId: string,
  raw: unknown,
  live: Live
): Promise<Checked<string[] | undefined>> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (!Array.isArray(raw) || raw.some((c) => typeof c !== "string")) {
    return { ok: false, error: "taskSources must be a list of claims" };
  }
  const claims = [...new Set(raw as string[])];
  const projectIds = claims.flatMap((c) => (c.startsWith("project:") ? [c.slice(8)] : []));
  const offered = new Set([...SOURCE_CLAIMS, ...(await moduleClaimOptions(db, userId, live))].map((o) => o.key));
  const loose = claims.filter(
    (c) => !c.startsWith("project:") && !offered.has(c) && !claimPaused(c, live)
  );
  if (loose.length) return { ok: false, error: `unknown claim ${loose[0]}` };
  const projects = projectIds.length ? await db.project.count({ where: { id: { in: projectIds }, userId } }) : 0;
  if (projects !== projectIds.length) {
    return { ok: false, error: "a claimed project wasn't found" };
  }
  return { ok: true, value: claims };
}

export interface Proof {
  canvasAssignmentId: string | null;
  proofTaskId: string | null;
}

/**
 * A boss's proof: one Canvas gradebook item or one task of the user's, or
 * neither (marked by hand). Undefined when the request leaves it alone. While
 * the function that keeps gradebook items is off, an item can't be checked
 * and is kept as sent: the boss waits on it (`proofPaused`).
 */
export async function checkProof(
  db: Db,
  userId: string,
  raw: { canvasAssignmentId?: unknown; proofTaskId?: unknown },
  live: Live
): Promise<Checked<Proof | undefined>> {
  if (raw.canvasAssignmentId === undefined && raw.proofTaskId === undefined) {
    return { ok: true, value: undefined };
  }
  const canvasAssignmentId = raw.canvasAssignmentId == null ? null : String(raw.canvasAssignmentId);
  const proofTaskId = raw.proofTaskId == null ? null : String(raw.proofTaskId);
  if (canvasAssignmentId && proofTaskId) {
    return { ok: false, error: "a boss has one proof: a Canvas item or a task" };
  }
  if (canvasAssignmentId && !proofPaused(live)) {
    const [item] = await moduleProofItems(db, userId, live, [canvasAssignmentId]);
    if (!item) return { ok: false, error: "that Canvas item isn't in your gradebook" };
  }
  if (proofTaskId) {
    const task = await db.task.findFirst({ where: { id: proofTaskId, userId }, select: { id: true } });
    if (!task) return { ok: false, error: "that task wasn't found" };
  }
  return { ok: true, value: { canvasAssignmentId, proofTaskId } };
}
