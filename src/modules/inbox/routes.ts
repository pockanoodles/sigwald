/**
 * The Inbox's HTTP handlers. Its private address is the only route in
 * Sigwald a stranger's request can reach with something to write, so it
 * takes little and checks everything: the token in the path is the
 * credential (stored only as its SHA-256), the body is at most 64 KB and 50
 * items, every field is checked (src/modules/inbox/receive.ts), and a full
 * Inbox says so instead of growing.
 *
 * - GET/POST/DELETE /api/sigwald/inbox/link (signed in): whether there's an
 *   address, make or replace it (shown once), turn it off.
 * - POST /api/sigwald/inbox/in/:token: send work.
 * - POST /api/sigwald/inbox/items: send work with an API token (inbox:write).
 */
import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { newDate } from "@/lib/date-utils";
import { hashToken, newSubscriptionToken } from "@/lib/ical-out";
import { logger } from "@/lib/logger";
import { type DbTransaction, prisma } from "@/lib/prisma";
import { publicUrl } from "@/lib/public-url";
import { userTimeZone } from "@/lib/user-time-zone";

import { moduleOffResponse } from "@/modules/api";
import { type PlanCounts, cleanResult } from "@/modules/connect/plan";
import { applyPull, applyPullIn } from "@/modules/connect/store";
import type { PulledItem } from "@/modules/connect/pull";
import { tasksChanged } from "@/modules/hooks";
import { MAX_BODY_BYTES, parseInbox } from "@/modules/inbox/receive";

const LOG_SOURCE = "InboxAPI";
const MODULE = "inbox" as const;
/** Open items past which it takes no new work until some is done. */
const MAX_OPEN_ITEMS = 500;
const LAST_USED_EVERY_MS = 10 * 60 * 1000;

function failed(message: string, error: unknown) {
  logger.error(
    message,
    { error: error instanceof Error ? error.message : String(error) },
    LOG_SOURCE
  );
  return NextResponse.json({ error: message }, { status: 500 });
}

async function signedIn(request: NextRequest) {
  const auth = await authenticateRequest(request, LOG_SOURCE, SESSION_ONLY);
  if ("response" in auth) return { response: auth.response };
  const off = await moduleOffResponse(auth.userId, MODULE);
  return off ? { response: off } : { userId: auth.userId };
}

const linkPath = (token: string) => `/api/sigwald/inbox/in/${token}`;

/** GET /api/sigwald/inbox/link */
export async function getLink(request: NextRequest) {
  try {
    const auth = await signedIn(request);
    if ("response" in auth) return auth.response;
    const link = await prisma.inboundLink.findUnique({
      where: { userId_moduleId: { userId: auth.userId, moduleId: MODULE } },
      select: { createdAt: true, lastUsedAt: true },
    });
    return NextResponse.json({
      link: link
        ? {
            createdAt: link.createdAt.toISOString(),
            lastUsedAt: link.lastUsedAt?.toISOString() ?? null,
          }
        : null,
    });
  } catch (error) {
    return failed("Failed to read the Inbox address", error);
  }
}

/** POST /api/sigwald/inbox/link — a new address; any old one stops working. */
export async function makeLink(request: NextRequest) {
  try {
    const auth = await signedIn(request);
    if ("response" in auth) return auth.response;
    const { token, tokenHash } = newSubscriptionToken();
    const link = await prisma.inboundLink.upsert({
      where: { userId_moduleId: { userId: auth.userId, moduleId: MODULE } },
      create: { userId: auth.userId, moduleId: MODULE, tokenHash },
      update: { tokenHash, createdAt: newDate(), lastUsedAt: null },
    });
    logger.info("Inbox address made", {}, LOG_SOURCE);
    return NextResponse.json({
      url: publicUrl(linkPath(token), request).toString(),
      link: { createdAt: link.createdAt.toISOString(), lastUsedAt: null },
    });
  } catch (error) {
    return failed("Failed to make the Inbox address", error);
  }
}

/** DELETE /api/sigwald/inbox/link — what was sent stays. */
export async function deleteLink(request: NextRequest) {
  try {
    const auth = await signedIn(request);
    if ("response" in auth) return auth.response;
    await prisma.inboundLink.deleteMany({
      where: { userId: auth.userId, moduleId: MODULE },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failed("Failed to turn the Inbox address off", error);
  }
}

type Taken = { response: NextResponse } | { body: Record<string, unknown> };

/**
 * The open-item limit: a 429 when what's sent would take the Inbox past it,
 * else null. Finishing things is always taken, so a full Inbox can be
 * emptied.
 */
async function overLimit(
  db: Pick<DbTransaction, "moduleItem">,
  userId: string,
  items: PulledItem[],
  now: Date
): Promise<NextResponse | null> {
  // What's still asked of the person: open here and not yet done by hand
  // (or, for a time, not yet over).
  const activeWhere = {
    userId,
    moduleId: MODULE,
    state: "open",
    OR: [
      {
        task: { status: { not: "completed" }, closedAt: null, droppedAt: null },
      },
      { event: { end: { gte: now } } },
    ],
  };
  const active = await db.moduleItem.count({ where: activeWhere });
  // Sending something already active again (a retry, an update) adds
  // nothing; anything else sent open adds one, a finished item reopened
  // included.
  const alreadyActive = new Set(
    (
      await db.moduleItem.findMany({
        where: {
          ...activeWhere,
          externalId: { in: items.map((i) => i.externalId) },
        },
        select: { externalId: true },
      })
    ).map((i) => i.externalId)
  );
  const adding = items.filter(
    (i) => i.state === "open" && !alreadyActive.has(i.externalId)
  ).length;
  if (adding > 0 && active + adding > MAX_OPEN_ITEMS) {
    return NextResponse.json(
      {
        error: `The Inbox holds ${active} open items; finish some before sending more`,
      },
      { status: 429 }
    );
  }
  return null;
}

function counted(items: PulledItem[], counts: PlanCounts) {
  return {
    received: items.length,
    created: counts.created,
    finished: counts.finished,
    waiting: counts.waiting,
  };
}

/** Nothing sent waits for room: the open-item limit bounds it instead. */
const applyOptions = (now: Date, timeZone: string) => ({
  now,
  timeZone,
  maxOpen: Number.MAX_SAFE_INTEGER,
});

/** Takes a batch with no revision, as the Inbox always has. */
async function admit(
  userId: string,
  items: PulledItem[],
  now: Date
): Promise<Taken> {
  const refused = await overLimit(prisma, userId, items, now);
  if (refused) return { response: refused };
  const applied = await applyPull(
    userId,
    MODULE,
    cleanResult({ items, complete: false }),
    applyOptions(now, await userTimeZone(prisma, userId))
  );
  return { body: counted(items, applied.counts) };
}

/**
 * Takes a batch that carries a revision. In one transaction, under a lock
 * for this sender: a revision older than the last one taken is refused
 * (409), the same one is a retry and is answered without being taken again,
 * and a newer one is checked against the limit, written, and remembered.
 * The items and the revision commit together, so neither outlives the
 * other, and everything runs on the transaction's one connection (the
 * desktop app has only one).
 */
async function admitInOrder(
  userId: string,
  producer: string,
  items: PulledItem[],
  revision: number,
  now: Date
): Promise<Taken> {
  const slot = { userId, moduleId: MODULE, producer };
  const lock = `receive:${userId}:${MODULE}:${producer}`;
  const timeZone = await userTimeZone(prisma, userId);
  const outcome = await prisma.$transaction(
    async (tx): Promise<Taken & { changed?: string[] }> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
      const seen = await tx.receiveRevision.findUnique({
        where: { userId_moduleId_producer: slot },
        select: { revision: true },
      });
      const last = seen ? Number(seen.revision) : null;
      if (last !== null && revision < last) {
        return {
          response: NextResponse.json(
            {
              error: "stale_revision",
              message: `Revision ${revision} is older than ${last}, the last one taken.`,
              revision: last,
            },
            { status: 409 }
          ),
        };
      }
      if (last === revision) {
        return { body: { received: items.length, duplicate: true, revision } };
      }
      const refused = await overLimit(tx, userId, items, now);
      if (refused) return { response: refused };
      const { counts, changed } = await applyPullIn(
        tx,
        userId,
        MODULE,
        cleanResult({ items, complete: false }),
        applyOptions(now, timeZone)
      );
      await tx.receiveRevision.upsert({
        where: { userId_moduleId_producer: slot },
        create: { ...slot, revision: BigInt(revision) },
        update: { revision: BigInt(revision) },
      });
      return { body: { ...counted(items, counts), revision }, changed };
    },
    { timeout: 60_000, maxWait: 20_000 }
  );
  if (outcome.changed?.length) {
    await tasksChanged(prisma, userId, outcome.changed);
  }
  return "response" in outcome
    ? { response: outcome.response }
    : { body: outcome.body };
}

/** Reads, checks and keeps one batch from `producer` for `userId`. */
async function take(
  request: NextRequest,
  userId: string,
  producer: string
): Promise<NextResponse> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Send at most 64 KB at a time" },
      { status: 413 }
    );
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Send at most 64 KB at a time" },
      { status: 413 }
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  }

  const now = newDate();
  const parsed = parseInbox(body, now);
  if ("problem" in parsed)
    return NextResponse.json({ error: parsed.problem }, { status: 400 });

  const taken =
    parsed.revision === undefined
      ? await admit(userId, parsed.items, now)
      : await admitInOrder(
          userId,
          producer,
          parsed.items,
          parsed.revision,
          now
        );
  return "response" in taken ? taken.response : NextResponse.json(taken.body);
}

/** POST /api/sigwald/inbox/in/:token: the private address. */
export async function receive(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const link = /^[A-Za-z0-9_-]{20,100}$/.test(token)
      ? await prisma.inboundLink.findUnique({
          where: { tokenHash: hashToken(token) },
        })
      : null;
    // Never says whether an address was ever real.
    if (!link || link.moduleId !== MODULE)
      return new NextResponse(null, { status: 404 });
    const off = await moduleOffResponse(link.userId, MODULE);
    if (off) return off;

    const response = await take(request, link.userId, `link:${link.id}`);
    const now = newDate();
    if (
      response.ok &&
      (!link.lastUsedAt ||
        now.getTime() - link.lastUsedAt.getTime() > LAST_USED_EVERY_MS)
    ) {
      await prisma.inboundLink.update({
        where: { id: link.id },
        data: { lastUsedAt: now },
      });
    }
    return response;
  } catch (error) {
    return failed("Failed to take what was sent", error);
  }
}

/**
 * POST /api/sigwald/inbox/items: the same, from a script holding an API
 * token with inbox:write (or signed in). Each token is its own sender, so
 * its revisions are its own.
 */
export async function receiveWithToken(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE, {
      scope: "inbox:write",
    });
    if ("response" in auth) return auth.response;
    const off = await moduleOffResponse(auth.userId, MODULE);
    if (off) return off;
    return await take(
      request,
      auth.userId,
      auth.via === "token" ? `token:${auth.tokenId}` : "session"
    );
  } catch (error) {
    return failed("Failed to take what was sent", error);
  }
}
