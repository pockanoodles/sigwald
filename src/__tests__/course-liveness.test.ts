import {
  courseLivenessFromAssignments,
  courseLivenessFromRecord,
  isNewCourse,
} from "@/lib/canvas/course-liveness";
import type { CanvasAssignment, CanvasCourse } from "@/lib/canvas/types";

const course = (extra: Partial<CanvasCourse> = {}) => ({ id: 1, name: "Any Course", ...extra }) as CanvasCourse;
const work = (due: string | null) => ({ id: 1, due_at: due }) as CanvasAssignment;
const day = (iso: string) => new Date(iso);

describe("courseLivenessFromRecord", () => {
  it("ends completed and deleted courses", () => {
    expect(courseLivenessFromRecord(course({ workflow_state: "completed" }), day("2026-10-01"))).toBe("ended");
    expect(courseLivenessFromRecord(course({ workflow_state: "deleted" }), day("2026-10-01"))).toBe("ended");
  });
  it("keeps a course whose term ends after a break", () => {
    const c = course({ term: { name: "Fall", end_at: "2027-01-20T00:00:00Z" } });
    expect(courseLivenessFromRecord(c, day("2026-12-25"))).toBe("live");
  });
  it("ends a course past its own end date when the course restricts to its dates", () => {
    const c = course({
      end_at: "2026-12-10T00:00:00Z",
      restrict_enrollments_to_course_dates: true,
      term: { end_at: "2027-06-01T00:00:00Z" },
    });
    expect(courseLivenessFromRecord(c, day("2026-12-25"))).toBe("ended");
  });
  it("follows the term when the course doesn't restrict to its own dates", () => {
    const c = course({ end_at: "2026-12-10T00:00:00Z", term: { end_at: "2027-06-01T00:00:00Z" } });
    expect(courseLivenessFromRecord(c, day("2026-12-25"))).toBe("live");
  });
  it("is undecided without dates", () => {
    expect(courseLivenessFromRecord(course({ workflow_state: "available" }), day("2026-12-25"))).toBe("undecided");
  });
});

describe("courseLivenessFromAssignments", () => {
  const now = day("2027-01-01T12:00:00Z");
  it("keeps a course with work due in the last weeks, on 1 January", () => {
    expect(courseLivenessFromAssignments([work("2026-12-15T00:00:00Z")], now)).toBe("live");
  });
  it("keeps a course with future work", () => {
    expect(courseLivenessFromAssignments([work("2027-02-01T00:00:00Z")], now)).toBe("live");
  });
  it("keeps a course whose old work still has a lock ahead", () => {
    const late = { id: 1, due_at: "2026-09-01T00:00:00Z", lock_at: "2027-01-15T00:00:00Z" } as CanvasAssignment;
    expect(courseLivenessFromAssignments([late], now)).toBe("live");
  });
  it("ends a course whose dated work is all old", () => {
    expect(courseLivenessFromAssignments([work("2026-04-01T00:00:00Z")], now)).toBe("ended");
  });
  it("is undecided for a course with no dated work", () => {
    expect(courseLivenessFromAssignments([], now)).toBe("undecided");
    expect(courseLivenessFromAssignments([work(null)], now)).toBe("undecided");
  });
});

describe("isNewCourse", () => {
  const now = day("2027-01-05T12:00:00Z");
  it("counts a shell made in the last few months", () => {
    expect(isNewCourse(course({ created_at: "2026-11-20T00:00:00Z" }), now)).toBe(true);
  });
  it("doesn't count an old shell or one without a date", () => {
    expect(isNewCourse(course({ created_at: "2026-04-01T00:00:00Z" }), now)).toBe(false);
    expect(isNewCourse(course({}), now)).toBe(false);
  });
});
