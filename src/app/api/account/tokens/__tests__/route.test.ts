import { getToken } from "next-auth/jwt";
import { NextRequest } from "next/server";

import { DELETE } from "@/app/api/account/tokens/[id]/route";
import { GET, POST } from "@/app/api/account/tokens/route";

import { MAX_TOKENS, hashApiToken, newApiToken } from "@/lib/auth/api-tokens";
import { prisma } from "@/lib/prisma";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    apiToken: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));
jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const db = prisma.apiToken as unknown as Record<string, jest.Mock>;
const session = getToken as jest.Mock;

const NOW = new Date("2026-12-03T15:00:00.000Z");
const URL = "http://localhost/api/account/tokens";

const post = (body: unknown, authorization?: string) =>
  new NextRequest(URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
  session.mockResolvedValue({ sub: "user-1" });
  db.count.mockResolvedValue(0);
  db.create.mockImplementation(async ({ data }) => ({
    id: "tok-1",
    name: data.name,
    prefix: data.prefix,
    scopes: data.scopes,
    createdAt: NOW,
    lastUsedAt: null,
    expiresAt: data.expiresAt,
  }));
});

afterEach(() => jest.useRealTimers());

describe("POST /api/account/tokens", () => {
  it("answers with the token once and stores only its hash", async () => {
    const response = await POST(
      post({
        name: " ops on the Mac ",
        scopes: ["tasks:read", "tasks:write", "tasks:read"],
        expiresInDays: 90,
      })
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      token: string;
      item: Record<string, unknown>;
    };
    expect(body.token).toMatch(/^sgw_[0-9A-Za-z]{43}$/);
    const { data } = db.create.mock.calls[0][0];
    expect(data).toEqual({
      userId: "user-1",
      name: "ops on the Mac",
      prefix: body.token.slice(0, 10),
      hash: hashApiToken(body.token),
      scopes: ["tasks:read", "tasks:write"],
      expiresAt: new Date(NOW.getTime() + 90 * 86_400_000),
    });
    expect(JSON.stringify(data)).not.toContain(body.token);
    expect(body.item).not.toHaveProperty("hash");
  });

  it("can't be reached with a token, whatever it carries", async () => {
    db.findUnique.mockResolvedValue({
      id: "tok-0",
      userId: "user-1",
      scopes: ["tasks:read", "tasks:write"],
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
    });
    const response = await POST(
      post(
        { name: "more", scopes: ["tasks:read"] },
        `Bearer ${newApiToken().token}`
      )
    );
    expect(response.status).toBe(403);
    expect(db.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ name: "x", scopes: [] }],
    [{ name: "x", scopes: ["admin:everything"] }],
    [{ name: "", scopes: ["tasks:read"] }],
    [{ name: "x", scopes: ["tasks:read"], expiresInDays: 7 }],
  ])("refuses %j", async (body) => {
    const response = await POST(post(body));
    expect(response.status).toBe(400);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("stops at the cap of live tokens", async () => {
    db.count.mockResolvedValue(MAX_TOKENS);
    const response = await POST(post({ name: "x", scopes: ["tasks:read"] }));
    expect(response.status).toBe(409);
    expect(db.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/account/tokens", () => {
  it("lists the person's unrevoked tokens without their hashes", async () => {
    db.findMany.mockResolvedValue([]);
    const response = await GET(new NextRequest(URL));
    expect(response.status).toBe(200);
    const query = db.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ userId: "user-1", revokedAt: null });
    expect(query.select).not.toHaveProperty("hash");
  });
});

describe("DELETE /api/account/tokens/:id", () => {
  it("revokes the person's own token", async () => {
    db.updateMany.mockResolvedValue({ count: 1 });
    const response = await DELETE(
      new NextRequest(`${URL}/tok-1`, { method: "DELETE" }),
      ctx("tok-1")
    );
    expect(response.status).toBe(204);
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "tok-1", userId: "user-1", revokedAt: null },
      data: { revokedAt: NOW },
    });
  });

  it("says no such token for someone else's or one already revoked", async () => {
    db.updateMany.mockResolvedValue({ count: 0 });
    const response = await DELETE(
      new NextRequest(`${URL}/tok-9`, { method: "DELETE" }),
      ctx("tok-9")
    );
    expect(response.status).toBe(404);
  });
});
