import { NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { MAX_TOKENS, newApiToken } from "@/lib/auth/api-tokens";
import { SCOPE_IDS, SESSION_ONLY, type Scope } from "@/lib/auth/scopes";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const LOG_SOURCE = "api-tokens";

/** What the list shows of a token: never its hash, and the token is gone. */
const SHOWN = {
  id: true,
  name: true,
  prefix: true,
  scopes: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
} as const;

const createSchema = z.object({
  name: z.string().trim().min(1, "Name it").max(80),
  scopes: z
    .array(z.enum(SCOPE_IDS as [Scope, ...Scope[]]))
    .min(1, "Give it at least one scope")
    .transform((s) => [...new Set(s)]),
  expiresInDays: z
    .union([z.literal(30), z.literal(90), z.literal(365)])
    .nullable()
    .default(null),
});

/** The person's tokens that haven't been revoked, newest first. */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) return auth.response;
    const tokens = await prisma.apiToken.findMany({
      where: { userId: auth.userId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: SHOWN,
    });
    return NextResponse.json({ tokens });
  } catch (error) {
    logger.error(
      "Couldn't list API tokens",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Couldn't list tokens" },
      { status: 500 }
    );
  }
}

/**
 * Makes a token and answers with it, the only time it's ever sent. Signed in
 * only: no token can make another.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
    if ("response" in auth) return auth.response;
    const parsed = createSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map((i) => i.message).join("; ") },
        { status: 400 }
      );
    }
    const now = new Date();
    const live = await prisma.apiToken.count({
      where: {
        userId: auth.userId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    if (live >= MAX_TOKENS) {
      return NextResponse.json(
        {
          error: `You have ${MAX_TOKENS} tokens already. Revoke one you don't use first.`,
        },
        { status: 409 }
      );
    }
    const { name, scopes, expiresInDays } = parsed.data;
    const { token, hash, prefix } = newApiToken();
    const item = await prisma.apiToken.create({
      data: {
        userId: auth.userId,
        name,
        prefix,
        hash,
        scopes,
        expiresAt: expiresInDays
          ? new Date(now.getTime() + expiresInDays * 86_400_000)
          : null,
      },
      select: SHOWN,
    });
    logger.info(
      "API token made",
      { tokenId: item.id, scopes: scopes.join(" ") },
      LOG_SOURCE
    );
    return NextResponse.json({ token, item }, { status: 201 });
  } catch (error) {
    logger.error(
      "Couldn't make an API token",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Couldn't make the token" },
      { status: 500 }
    );
  }
}
