/**
 * What counts as outstanding work, defined once so Focus, the attention list
 * and the course library never disagree.
 *
 * A source can close a task without anyone ticking it: Canvas closes an
 * assignment that locked without a submission (`missed`) or whose course
 * ended. The module records that as `closedAt` while `status` still reads
 * todo — a missed assignment is closed, not completed. The person can also
 * let a task go (`droppedAt`), which no source touches.
 */
import type { Prisma } from "@prisma/client";

import { moduleOpenTaskWhere } from "@/modules/hooks";
import type { FunctionId } from "@/modules/types";

/** Not done, not closed by its source, and not dropped by the person. */
export function notClosedWhere(): Prisma.TaskWhereInput {
  return { status: { not: "completed" }, closedAt: null, droppedAt: null };
}

/**
 * Work someone can act on now: not closed, a top-level task, not deferred,
 * already unlocked, and still open by the rules of every live function
 * (`moduleOpenTaskWhere`: Courses drops an ended course's work). Work an
 * off function owns isn't filtered here: read through `gate.db`, which
 * hides it.
 *
 * `deferredWithDue` also loads deferred tasks that have a due date, for a
 * caller that applies `deferralHides` itself: a deferral that ends after the
 * deadline doesn't hide the task. SQL can't read a date-only due the way
 * `dueBy` does, so that check runs in code.
 */
export function openWorkWhere(
  userId: string,
  now: Date,
  live: ReadonlySet<FunctionId>,
  { deferredWithDue = false }: { deferredWithDue?: boolean } = {}
): Prisma.TaskWhereInput {
  return {
    userId,
    parentTaskId: null,
    AND: [
      notClosedWhere(),
      {
        OR: [
          { postponedUntil: null },
          { postponedUntil: { lte: now } },
          ...(deferredWithDue ? [{ dueDate: { not: null } }] : []),
        ],
      },
      { OR: [{ unlockAt: null }, { unlockAt: { lte: now } }] },
      ...moduleOpenTaskWhere(live),
    ],
  };
}
