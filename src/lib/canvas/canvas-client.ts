/**
 * Thin Canvas LMS REST client (read-only). Uses a personal access token.
 *
 * Sigwald's one egress to Canvas: everything it reads — courses and grades,
 * assignments and submissions, modules, files, announcements, inbox — comes
 * through here, and nothing here writes. Inbox threads are fetched with
 * `auto_mark_as_read=false` so reading them never marks them read in Canvas.
 */

import type {
  CanvasAnnouncement,
  CanvasAssignment,
  CanvasAssignmentGroup,
  CanvasConversation,
  CanvasCourse,
  CanvasFile,
  CanvasModule,
  CanvasModuleItem,
  CanvasPage,
  CanvasQuiz,
  CanvasSubmission,
} from "@/lib/canvas/types";
import { NEEDS_NEW_TOKEN } from "@/lib/canvas/token-refused";

export interface CanvasClientConfig {
  /** e.g. https://school.instructure.com — no trailing slash */
  baseUrl: string;
  accessToken: string;
}

/** A call Canvas refused; `status` tells a hidden page apart from a failure. */
export class CanvasApiError extends Error {
  constructor(
    readonly status: number,
    detail: string
  ) {
    super(`Canvas API ${status}: ${detail}`);
    this.name = "CanvasApiError";
  }
}

const MAKE_ONE =
  "Make one in Canvas (Account → Settings → + New access token) and paste it in the Northeastern Undergraduate settings.";

/**
 * Canvas refused the token itself (expired, deleted, mistyped), not one page,
 * so every read fails until a new one is pasted. On 2026-12-07 an expired
 * token stopped School's sync, and the only sign was raw JSON on /courses.
 */
export class CanvasTokenRefused extends CanvasApiError {
  constructor(readonly expiredAt: Date | null) {
    super(401, "token refused");
    this.name = "CanvasTokenRefused";
    // Neutral on purpose: the same words answer "Test token" on a just-pasted one.
    this.message = expiredAt
      ? `${NEEDS_NEW_TOKEN} this one expired ${expiredAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}. ${MAKE_ONE}`
      : `${NEEDS_NEW_TOKEN} Canvas doesn't accept this one. ${MAKE_ONE}`;
  }
}

/**
 * For a sync's per-course and per-read catches: a refused token stops the
 * whole sync, since every read after it fails too. Noted as one more problem
 * line, it would hide behind "MISM2301 announcements unavailable (Canvas 401)"
 * until the next sync's first read.
 */
export function stopOnRefusedToken(error: unknown): void {
  if (error instanceof CanvasTokenRefused) throw error;
}

/**
 * Canvas answers 401 for a dead token ("Expired access token.", with
 * `expired_at`, or "Invalid access token.") and also for a page a student may
 * not see ("user not authorized to perform that action"). Only the first kind
 * is about the token.
 */
export function tokenRefusal(status: number, body: string): CanvasTokenRefused | null {
  if (status !== 401 || !/(invalid|expired|revoked) access token/i.test(body)) return null;
  const expired = /"expired_at"\s*:\s*"([^"]+)"/.exec(body)?.[1];
  const at = expired ? new Date(expired) : null;
  return new CanvasTokenRefused(at && !Number.isNaN(at.getTime()) ? at : null);
}

/**
 * Whether Canvas refused because the course hides this from students (SCHM
 * and INTB answer 404 "That page has been disabled for this course" for their
 * quiz lists) rather than because something broke. Throttling also answers
 * 403, so that one is a failure, and so is a refused token: read as hidden,
 * it would empty whatever the read covers.
 */
export function isHiddenFromStudents(error: unknown): boolean {
  return (
    error instanceof CanvasApiError &&
    !(error instanceof CanvasTokenRefused) &&
    (error.status === 401 || error.status === 403 || error.status === 404) &&
    !/rate limit/i.test(error.message)
  );
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

async function canvasFetch<T>(
  config: CanvasClientConfig,
  path: string,
  init?: RequestInit
): Promise<T> {
  const url = `${normalizeBaseUrl(config.baseUrl)}${path.startsWith("/") ? path : `/${path}`}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      Accept: "application/json",
      ...(init?.headers as Record<string, string>),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw tokenRefusal(res.status, text) ?? new CanvasApiError(res.status, text.slice(0, 200) || res.statusText);
  }

  return res.json() as Promise<T>;
}

/** Paginated GET (page/per_page) until empty or short page. */
async function canvasFetchAll<T>(
  config: CanvasClientConfig,
  pathWithQuery: string
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  const sep = pathWithQuery.includes("?") ? "&" : "?";

  while (true) {
    const chunk = await canvasFetch<T[]>(
      config,
      `${pathWithQuery}${sep}per_page=100&page=${page}`
    );
    if (!Array.isArray(chunk) || chunk.length === 0) {
      break;
    }
    items.push(...chunk);
    if (chunk.length < 100) {
      break;
    }
    page += 1;
  }

  return items;
}

export function createCanvasClient(config: CanvasClientConfig) {
  return {
    /** Active enrollments with this student's course grade, the term and the letter scheme. */
    async listActiveCourses(): Promise<CanvasCourse[]> {
      return canvasFetchAll<CanvasCourse>(
        config,
        "/api/v1/courses?enrollment_state=active&include[]=total_scores&include[]=term&include[]=grading_scheme"
      );
    },

    async listAssignmentGroups(courseId: number): Promise<CanvasAssignmentGroup[]> {
      return canvasFetchAll<CanvasAssignmentGroup>(
        config,
        `/api/v1/courses/${courseId}/assignment_groups`
      );
    },

    /**
     * Assignments with the current user's submission and, where the instructor
     * shares them, class score statistics.
     */
    async listAssignments(courseId: number): Promise<CanvasAssignment[]> {
      return canvasFetchAll<CanvasAssignment>(
        config,
        `/api/v1/courses/${courseId}/assignments?include[]=submission&include[]=score_statistics`
      );
    },

    /**
     * This student's submissions with grader comments and rubric marks — what
     * the assignment list's embedded submission leaves out.
     */
    async listSubmissions(courseId: number): Promise<CanvasSubmission[]> {
      return canvasFetchAll<CanvasSubmission>(
        config,
        `/api/v1/courses/${courseId}/students/submissions?student_ids[]=self&include[]=submission_comments&include[]=rubric_assessment`
      );
    },

    /** Classic quizzes: time limit, attempts, LockDown Browser. */
    async listQuizzes(courseId: number): Promise<CanvasQuiz[]> {
      return canvasFetchAll<CanvasQuiz>(config, `/api/v1/courses/${courseId}/quizzes`);
    },

    /**
     * Announcements for several courses in one call. Canvas only returns the
     * last two weeks unless given a window, so the caller passes one.
     */
    async listAnnouncements(
      courseIds: number[],
      window: { start: Date; end: Date }
    ): Promise<CanvasAnnouncement[]> {
      if (courseIds.length === 0) {
        return [];
      }
      const day = (d: Date) => d.toISOString().slice(0, 10);
      const contexts = courseIds.map((id) => `context_codes[]=course_${id}`).join("&");
      return canvasFetchAll<CanvasAnnouncement>(
        config,
        `/api/v1/announcements?${contexts}&start_date=${day(window.start)}&end_date=${day(window.end)}`
      );
    },

    /**
     * The newest Inbox threads, newest first. One page is plenty for a
     * sync that runs every few minutes.
     */
    async listConversations(): Promise<CanvasConversation[]> {
      return canvasFetch<CanvasConversation[]>(
        config,
        "/api/v1/conversations?scope=inbox&per_page=50"
      );
    },

    /** One Inbox thread with its messages. Never marks it read. */
    async getConversation(conversationId: number): Promise<CanvasConversation> {
      return canvasFetch<CanvasConversation>(
        config,
        `/api/v1/conversations/${conversationId}?auto_mark_as_read=false`
      );
    },

    /** One course with its syllabus body and term name. */
    async getCourse(courseId: number): Promise<CanvasCourse> {
      return canvasFetch<CanvasCourse>(
        config,
        `/api/v1/courses/${courseId}?include[]=syllabus_body&include[]=term`
      );
    },

    /**
     * Modules in Canvas order, each with its items. Canvas leaves `items` off
     * large modules even when asked, so those are fetched separately.
     */
    async listModules(courseId: number): Promise<CanvasModule[]> {
      const modules = await canvasFetchAll<CanvasModule>(
        config,
        `/api/v1/courses/${courseId}/modules?include[]=items&include[]=content_details`
      );
      for (const m of modules) {
        if (!m.items) {
          m.items = await canvasFetchAll<CanvasModuleItem>(
            config,
            `/api/v1/courses/${courseId}/modules/${m.id}/items?include[]=content_details`
          );
        }
      }
      return modules;
    },

    async getPage(courseId: number, pageSlug: string): Promise<CanvasPage> {
      return canvasFetch<CanvasPage>(
        config,
        `/api/v1/courses/${courseId}/pages/${encodeURIComponent(pageSlug)}`
      );
    },

    /**
     * File metadata. Students can't list a course's files (403), but a file
     * reached from a module or an assignment is readable by id.
     */
    async getFile(courseId: number, fileId: number): Promise<CanvasFile> {
      return canvasFetch<CanvasFile>(
        config,
        `/api/v1/courses/${courseId}/files/${fileId}`
      );
    },

    /**
     * Download a file's bytes from its signed `url`. Streamed, so a large
     * slide deck never sits whole in memory.
     */
    async downloadFile(file: CanvasFile): Promise<ReadableStream<Uint8Array>> {
      if (!file.url) {
        throw new Error(`Canvas file ${file.id} has no download URL`);
      }
      const res = await fetch(file.url, {
        headers: { Authorization: `Bearer ${config.accessToken}` },
        cache: "no-store",
      });
      if (!res.ok || !res.body) {
        throw new Error(`Canvas file download ${res.status}`);
      }
      return res.body;
    },

    /** Smoke test token + base URL. */
    async validateConnection(): Promise<boolean> {
      await canvasFetch<unknown>(config, "/api/v1/users/self/profile");
      return true;
    },
  };
}

export type CanvasClient = ReturnType<typeof createCanvasClient>;
