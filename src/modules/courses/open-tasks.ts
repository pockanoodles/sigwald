/**
 * Which of Courses' tasks are still open work (the `openTaskWhere` slot):
 * none of a Canvas course that has ended (`Course.endedAt`), reached through
 * the course assignment. A task with no assignment stays. Only a filter: the
 * task isn't touched, and it comes back when the course is live again.
 */
import type { Prisma } from "@prisma/client";

export const liveCourseWhere: Prisma.TaskWhereInput = {
  OR: [
    { courseAssignment: null },
    { courseAssignment: { course: { endedAt: null } } },
  ],
};
