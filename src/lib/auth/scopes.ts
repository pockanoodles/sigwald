/**
 * What an API token may do. Each scope is a resource and a verb; a route that
 * a token may reach names the one scope it needs, and a route that names none
 * is the signed-in person's alone (SESSION_ONLY). So a new route takes no
 * token until someone decides which may reach it.
 *
 * Kept narrow on purpose: accepting or dismissing a proposal, deleting a task,
 * connecting an account or making another token stay session-only.
 */
export const SCOPES = {
  "tasks:read": "Read your tasks and what Focus would show",
  "tasks:write": "Add and edit tasks, finish and drop them",
  "intake:submit": "Propose tasks for you to accept or dismiss",
  "inbox:write": "Send tasks and events to your Inbox",
  "goals:write": "Send your goals and their plans",
  "work:read": "Read your shifts",
  "work:write": "Import shifts and contacts, and edit a shift",
  "code:write": "Send the days you coded",
  "school:read": "Read your courses, class schedule, grades, announcements and course files",
  "school:write": "Put in a term's class schedule, and correct an assignment where Canvas is wrong",
  "progress:read": "Read your XP and what you finished",
  "health:read": "Check that Sigwald and its database answer",
} as const;

export type Scope = keyof typeof SCOPES;

export const SCOPE_IDS = Object.keys(SCOPES) as Scope[];

export function isScope(value: unknown): value is Scope {
  return typeof value === "string" && Object.hasOwn(SCOPES, value);
}

/**
 * Who may call a route: a session, or a token carrying `scope`; or only a
 * session. Every call to authenticateRequest passes one.
 */
export type AuthPolicy = { scope: Scope } | { session: "only" };

export const SESSION_ONLY: AuthPolicy = { session: "only" };
