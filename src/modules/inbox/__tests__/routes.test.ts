import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { applyPull, applyPullIn } from "@/modules/connect/store";
import { tasksChanged } from "@/modules/hooks";
import { receive, receiveWithToken } from "@/modules/inbox/routes";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/prisma", () => {
  const tx = {
    $executeRaw: jest.fn(),
    receiveRevision: { findUnique: jest.fn(), upsert: jest.fn() },
    moduleItem: { count: jest.fn(), findMany: jest.fn() },
  };
  return {
    prisma: {
      __tx: tx,
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
      moduleItem: { count: jest.fn(), findMany: jest.fn() },
      inboundLink: { findUnique: jest.fn(), update: jest.fn() },
    },
  };
});
jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));
jest.mock("@/lib/user-time-zone", () => ({
  userTimeZone: jest.fn(async () => "America/New_York"),
}));
jest.mock("@/modules/api", () => ({
  moduleOffResponse: jest.fn(async () => null),
}));
jest.mock("@/modules/connect/store", () => ({
  applyPull: jest.fn(),
  applyPullIn: jest.fn(),
}));
jest.mock("@/modules/hooks", () => ({ tasksChanged: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;
const tx = db.__tx;
const auth = authenticateRequest as jest.Mock;
const apply = applyPull as jest.Mock;
const applyIn = applyPullIn as jest.Mock;
const changed = tasksChanged as jest.Mock;

const URL = "http://localhost/api/sigwald/inbox/items";
const send = (body: unknown) =>
  new NextRequest(URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const batch = (revision?: number) => ({
  items: [{ id: "a", title: "Send Mara the deck" }],
  ...(revision === undefined ? {} : { revision }),
});

beforeEach(() => {
  jest.clearAllMocks();
  auth.mockResolvedValue({ userId: "user-1", via: "token", tokenId: "tok-1" });
  db.moduleItem.count.mockResolvedValue(0);
  db.moduleItem.findMany.mockResolvedValue([]);
  tx.moduleItem.count.mockResolvedValue(0);
  tx.moduleItem.findMany.mockResolvedValue([]);
  apply.mockResolvedValue({
    counts: { created: 1, finished: 0, waiting: 0 },
  });
  applyIn.mockResolvedValue({
    counts: { created: 1, finished: 0, waiting: 0 },
    changed: ["task-1"],
  });
});

describe("POST /api/sigwald/inbox/items", () => {
  it("needs a token with inbox:write, and each token is its own sender", async () => {
    tx.receiveRevision.findUnique.mockResolvedValue(null);
    const response = await receiveWithToken(send(batch(1)));
    expect(auth).toHaveBeenCalledWith(expect.anything(), expect.any(String), {
      scope: "inbox:write",
    });
    expect(response.status).toBe(200);
    expect(tx.receiveRevision.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_moduleId_producer: {
            userId: "user-1",
            moduleId: "inbox",
            producer: "token:tok-1",
          },
        },
      })
    );
  });

  it("passes a refusal from the token check straight back", async () => {
    auth.mockResolvedValue({
      response: new Response(null, { status: 403 }),
    });
    const response = await receiveWithToken(send(batch()));
    expect(response.status).toBe(403);
    expect(apply).not.toHaveBeenCalled();
  });

  it("takes a newer revision, under the sender's lock, and remembers it", async () => {
    tx.receiveRevision.findUnique.mockResolvedValue({ revision: BigInt(40) });
    const response = await receiveWithToken(send(batch(41)));
    expect(await response.json()).toMatchObject({ created: 1, revision: 41 });
    expect(tx.$executeRaw).toHaveBeenCalled();
    // The items and the revision share one transaction and one connection.
    expect(applyIn).toHaveBeenCalledWith(
      tx,
      "user-1",
      "inbox",
      expect.anything(),
      expect.anything()
    );
    expect(apply).not.toHaveBeenCalled();
    expect(db.moduleItem.count).not.toHaveBeenCalled();
    expect(tx.moduleItem.count).toHaveBeenCalled();
    expect(changed).toHaveBeenCalledWith(db, "user-1", ["task-1"]);
    expect(tx.receiveRevision.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { revision: BigInt(41) } })
    );
  });

  it("refuses an older revision, so it can't undo a newer batch", async () => {
    tx.receiveRevision.findUnique.mockResolvedValue({ revision: BigInt(41) });
    const response = await receiveWithToken(send(batch(40)));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: "stale_revision",
      revision: 41,
    });
    expect(applyIn).not.toHaveBeenCalled();
    expect(tx.receiveRevision.upsert).not.toHaveBeenCalled();
  });

  it("answers the same revision again as a retry, without taking it twice", async () => {
    tx.receiveRevision.findUnique.mockResolvedValue({ revision: BigInt(41) });
    const response = await receiveWithToken(send(batch(41)));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ duplicate: true });
    expect(applyIn).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("doesn't move the revision when a full Inbox refuses the batch", async () => {
    tx.receiveRevision.findUnique.mockResolvedValue(null);
    tx.moduleItem.count.mockResolvedValue(500);
    const response = await receiveWithToken(send(batch(1)));
    expect(response.status).toBe(429);
    expect(applyIn).not.toHaveBeenCalled();
    expect(tx.receiveRevision.upsert).not.toHaveBeenCalled();
  });

  it("takes a batch without a revision as before, with no lock", async () => {
    const response = await receiveWithToken(send(batch()));
    expect(response.status).toBe(200);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/sigwald/inbox/in/:token", () => {
  it("keys the address's revisions to the address", async () => {
    db.inboundLink.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "user-1",
      moduleId: "inbox",
      lastUsedAt: null,
    });
    tx.receiveRevision.findUnique.mockResolvedValue(null);
    const response = await receive(send(batch(3)), {
      params: Promise.resolve({ token: "a".repeat(43) }),
    });
    expect(response.status).toBe(200);
    expect(auth).not.toHaveBeenCalled();
    expect(tx.receiveRevision.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ producer: "link:link-1" }),
      })
    );
    expect(db.inboundLink.update).toHaveBeenCalled();
  });
});
