import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";

import { logger } from "@/lib/logger";

import { TOKEN_PREFIX, checkApiToken } from "./api-tokens";
import type { AuthPolicy } from "./scopes";

const LOG_SOURCE = "APIAuth";

export type AuthResult =
  | { userId: string; via: "session" }
  | { userId: string; via: "token"; tokenId: string }
  | { response: NextResponse };

function bearerOf(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

function refuse(
  status: 401 | 403,
  error: string,
  message: string,
  logSource: string,
  extra: Record<string, string> = {}
): { response: NextResponse } {
  logger.warn("API token refused", { error, ...extra }, logSource);
  return {
    response: NextResponse.json({ error, message, ...extra }, { status }),
  };
}

const TOKEN_REFUSED = {
  unknown: "This token isn't one Sigwald knows.",
  revoked: "This token was revoked. Make a new one in Settings, API tokens.",
  expired: "This token expired. Make a new one in Settings, API tokens.",
} as const;

/**
 * Who is asking, under the route's policy. A `Bearer sgw_…` header is an API
 * token: it must still work and carry the route's scope, and a session-only
 * route refuses it whatever it carries. Anything else is the session: the
 * browser's cookie, or the session JWT ops mints until it moves to a token.
 *
 * @returns `{ userId, via }`, or `{ response }` to send back as is.
 */
export async function authenticateRequest(
  request: NextRequest,
  logSource: string,
  policy: AuthPolicy
): Promise<AuthResult> {
  const bearer = bearerOf(request);
  if (bearer?.startsWith(TOKEN_PREFIX)) {
    if (!("scope" in policy)) {
      return refuse(
        403,
        "session_only",
        "Only you, signed in, can do this: no token reaches it.",
        logSource
      );
    }
    const check = await checkApiToken(bearer);
    if (!check.ok) {
      return refuse(
        401,
        `token_${check.reason}`,
        TOKEN_REFUSED[check.reason],
        logSource
      );
    }
    if (!check.scopes.includes(policy.scope)) {
      return refuse(
        403,
        "missing_scope",
        `This token wasn't given ${policy.scope}.`,
        logSource,
        { scope: policy.scope }
      );
    }
    return { userId: check.userId, via: "token", tokenId: check.tokenId };
  }

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  if (!token) {
    logger.warn("Unauthorized access attempt to API", {}, logSource);
    return { response: new NextResponse("Unauthorized", { status: 401 }) };
  }

  const userId = token.sub;
  if (!userId) {
    logger.warn("No user ID found in token", {}, logSource);
    return { response: new NextResponse("Unauthorized", { status: 401 }) };
  }

  return { userId, via: "session" };
}

/**
 * Middleware to ensure a user is authenticated for API routes
 * @param req The Next.js request object
 * @returns A response if authentication fails, or null if authentication succeeds
 */
export async function requireAuth(
  req: NextRequest
): Promise<NextResponse | null> {
  try {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

    if (!token) {
      logger.warn(
        "Unauthenticated API access attempt",
        { path: req.nextUrl.pathname },
        LOG_SOURCE
      );
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return null; // Authentication successful
  } catch (error) {
    logger.error(
      "Error in API authentication",
      {
        error: error instanceof Error ? error.message : "Unknown error",
        path: req.nextUrl.pathname,
      },
      LOG_SOURCE
    );

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * Middleware to ensure a user is an admin for API routes
 * @param req The Next.js request object
 * @returns A response if authorization fails, or null if authorization succeeds
 */
export async function requireAdmin(
  req: NextRequest
): Promise<NextResponse | null> {
  try {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

    if (!token) {
      logger.warn(
        "Unauthenticated admin API access attempt",
        { path: req.nextUrl.pathname },
        LOG_SOURCE
      );
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (token.role !== "admin") {
      logger.warn(
        "Non-admin user attempted to access admin API",
        { userId: token.sub ?? "unknown", path: req.nextUrl.pathname },
        LOG_SOURCE
      );

      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    return null; // Authorization successful
  } catch (error) {
    logger.error(
      "Error in API admin authorization",
      {
        error: error instanceof Error ? error.message : "Unknown error",
        path: req.nextUrl.pathname,
      },
      LOG_SOURCE
    );

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
