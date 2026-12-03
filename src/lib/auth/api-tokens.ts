/**
 * API tokens: `sgw_` and 43 base62 characters (256 random bits), shown once
 * when made and stored only as a SHA-256 hash, so a copy of the database
 * holds nothing that works. A lookup is by hash, so no compare can leak
 * timing.
 */
import { createHash, randomBytes } from "node:crypto";

import { prisma } from "@/lib/prisma";

import { type Scope, isScope } from "./scopes";

export const TOKEN_PREFIX = "sgw_";
const BODY_LENGTH = 43;
const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** What the list shows: `sgw_` and six characters. */
const SHOWN = TOKEN_PREFIX.length + 6;
/** lastUsedAt is written at most this often per token. */
const TOUCH_EVERY_MS = 60_000;

/** The most live tokens one person may hold. */
export const MAX_TOKENS = 25;

export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function looksLikeApiToken(value: string): boolean {
  return (
    value.startsWith(TOKEN_PREFIX) &&
    value.length === TOKEN_PREFIX.length + BODY_LENGTH &&
    /^[0-9A-Za-z]+$/.test(value.slice(TOKEN_PREFIX.length))
  );
}

/** A new token, its hash and the part the list shows. */
export function newApiToken(): { token: string; hash: string; prefix: string } {
  let body = "";
  while (body.length < BODY_LENGTH) {
    for (const byte of randomBytes(64)) {
      // 248 = 62 × 4: drop the rest so every character is equally likely.
      if (byte < 248 && body.length < BODY_LENGTH) body += ALPHABET[byte % 62];
    }
  }
  const token = TOKEN_PREFIX + body;
  return { token, hash: hashApiToken(token), prefix: token.slice(0, SHOWN) };
}

export type TokenCheck =
  | { ok: true; userId: string; tokenId: string; scopes: Scope[] }
  | { ok: false; reason: "unknown" | "revoked" | "expired" };

/** Finds the token a request carries and says whether it still works. */
export async function checkApiToken(
  token: string,
  now = new Date()
): Promise<TokenCheck> {
  if (!looksLikeApiToken(token)) return { ok: false, reason: "unknown" };
  const row = await prisma.apiToken.findUnique({
    where: { hash: hashApiToken(token) },
    select: {
      id: true,
      userId: true,
      scopes: true,
      expiresAt: true,
      revokedAt: true,
      lastUsedAt: true,
    },
  });
  if (!row) return { ok: false, reason: "unknown" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt && row.expiresAt <= now) {
    return { ok: false, reason: "expired" };
  }
  if (
    !row.lastUsedAt ||
    now.getTime() - row.lastUsedAt.getTime() >= TOUCH_EVERY_MS
  ) {
    // Best effort: a failed write never refuses the request.
    await prisma.apiToken
      .update({ where: { id: row.id }, data: { lastUsedAt: now } })
      .catch(() => undefined);
  }
  return {
    ok: true,
    userId: row.userId,
    tokenId: row.id,
    scopes: row.scopes.filter(isScope),
  };
}
