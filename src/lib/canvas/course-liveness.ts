import type { CanvasAssignment, CanvasCourse } from "./types";

/**
 * Whether a course is still running, from what any Canvas school sends: no
 * term calendar and no course-name conventions.
 *
 * In order of strength:
 *  1. `workflow_state` completed/deleted, or an enrollment that is concluded:
 *     over.
 *  2. The course's own `end_at` when it restricts participation to its own
 *     dates, else its term's `end_at`: past means over,
 *     future means live. Schools that set dates are decided here, so a break
 *     between terms never ends anything.
 *  3. Schools that leave dates empty (Northeastern's Canvas does): the
 *     assignment dates. Live if anything is due or locks within the recent
 *     window or in the future. Over only when the course has dated work and
 *     all of it is older than the window.
 *  4. No evidence either way (no dated work): undecided, and the sync keeps
 *     what it already believed. A course it tracks stays live (absence of
 *     evidence never ends a course); one it has never seen comes in only if
 *     Canvas made it recently (a new term's shell, before its first due date).
 *     Northeastern never concludes enrollments, so Canvas lists every course
 *     ever taken, and most old ones have no dated work at all.
 *
 * Ending is only a marker (`Course.endedAt`), and the next sync that finds
 * the course live again clears it.
 */

/** Dated work this recent, or later, keeps a course live. Longer than any term break. */
export const RECENT_ASSIGNMENT_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;

export type LivenessVerdict = "live" | "ended" | "undecided";

/** Decide from the course record alone; "undecided" means look at its assignments. */
export function courseLivenessFromRecord(course: CanvasCourse, now: Date): LivenessVerdict {
  if (course.workflow_state === "completed" || course.workflow_state === "deleted") {
    return "ended";
  }
  if (course.concluded === true) {
    return "ended";
  }
  // A course's own end date governs only when the course restricts
  // participation to its dates; otherwise Canvas follows the term's.
  const ownEnd = course.restrict_enrollments_to_course_dates ? course.end_at : null;
  const endText = ownEnd ?? course.term?.end_at ?? null;
  if (endText) {
    const end = new Date(endText).getTime();
    if (!Number.isNaN(end)) {
      return end >= now.getTime() ? "live" : "ended";
    }
  }
  return "undecided";
}

/** Decide from assignment dates; see the module note, steps 3 and 4. */
export function courseLivenessFromAssignments(
  assignments: CanvasAssignment[],
  now: Date
): LivenessVerdict {
  const cutoff = now.getTime() - RECENT_ASSIGNMENT_WINDOW_MS;
  let dated = 0;
  for (const a of assignments) {
    // The later of due and lock: an old due date with a lock still ahead
    // (late work accepted until January) is current work, not an ended course.
    const times = [a.due_at, a.lock_at]
      .map((text) => (text ? new Date(text).getTime() : Number.NaN))
      .filter((t) => !Number.isNaN(t));
    if (times.length === 0) {
      continue;
    }
    const time = Math.max(...times);
    dated += 1;
    if (time >= cutoff) {
      return "live";
    }
  }
  return dated > 0 ? "ended" : "undecided";
}

/** A course shell made this recently is a new term's, not an old one. */
export const NEW_COURSE_WINDOW_MS = 120 * 24 * 60 * 60 * 1000;

/** Whether Canvas made this course recently enough to count as a new term's. */
export function isNewCourse(course: CanvasCourse, now: Date): boolean {
  const created = course.created_at ? new Date(course.created_at).getTime() : Number.NaN;
  return !Number.isNaN(created) && now.getTime() - created <= NEW_COURSE_WINDOW_MS;
}
