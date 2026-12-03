import { getToken } from "next-auth/jwt";
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import {
  hashApiToken,
  looksLikeApiToken,
  newApiToken,
} from "@/lib/auth/api-tokens";
import { SESSION_ONLY } from "@/lib/auth/scopes";
import { prisma } from "@/lib/prisma";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: { apiToken: { findUnique: jest.fn(), update: jest.fn() } },
}));
jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const findUnique = prisma.apiToken.findUnique as jest.Mock;
const update = prisma.apiToken.update as jest.Mock;
const session = getToken as jest.Mock;

const NOW = new Date("2026-12-03T15:00:00.000Z");

const request = (authorization?: string) =>
  new NextRequest("http://localhost/api/tasks", {
    headers: authorization ? { authorization } : {},
  });

function row(over: Record<string, unknown> = {}) {
  return {
    id: "tok-1",
    userId: "user-1",
    scopes: ["tasks:read"],
    expiresAt: null,
    revokedAt: null,
    lastUsedAt: null,
    ...over,
  };
}

async function refusal(
  result: Awaited<ReturnType<typeof authenticateRequest>>
) {
  if (!("response" in result)) throw new Error("expected a refusal");
  return {
    status: result.response.status,
    body: (await result.response.json()) as Record<string, string>,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
  update.mockResolvedValue({});
});

afterEach(() => jest.useRealTimers());

describe("newApiToken", () => {
  it("is sgw_ and 43 base62 characters, stored only as its hash", () => {
    const a = newApiToken();
    const b = newApiToken();
    expect(a.token).toMatch(/^sgw_[0-9A-Za-z]{43}$/);
    expect(looksLikeApiToken(a.token)).toBe(true);
    expect(a.hash).toBe(hashApiToken(a.token));
    expect(a.hash).not.toContain(a.token.slice(4));
    expect(a.prefix).toBe(a.token.slice(0, 10));
    expect(a.token).not.toBe(b.token);
  });
});

describe("authenticateRequest with a token", () => {
  const { token } = newApiToken();

  it("lets a token with the route's scope through, as its person", async () => {
    findUnique.mockResolvedValue(row());
    const result = await authenticateRequest(request(`Bearer ${token}`), "t", {
      scope: "tasks:read",
    });
    expect(result).toEqual({
      userId: "user-1",
      via: "token",
      tokenId: "tok-1",
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { hash: hashApiToken(token) } })
    );
    // It never looks at a session once a token is given.
    expect(session).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { id: "tok-1" },
      data: { lastUsedAt: NOW },
    });
  });

  it("writes when it was used at most once a minute", async () => {
    findUnique.mockResolvedValue(
      row({ lastUsedAt: new Date(NOW.getTime() - 10_000) })
    );
    await authenticateRequest(request(`Bearer ${token}`), "t", {
      scope: "tasks:read",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses a token without the route's scope", async () => {
    findUnique.mockResolvedValue(row({ scopes: ["tasks:read", "bogus"] }));
    const result = await authenticateRequest(request(`Bearer ${token}`), "t", {
      scope: "tasks:write",
    });
    expect(await refusal(result)).toEqual({
      status: 403,
      body: expect.objectContaining({
        error: "missing_scope",
        scope: "tasks:write",
      }),
    });
  });

  it("refuses any token on a session-only route, without looking it up", async () => {
    session.mockResolvedValue({ sub: "user-1" });
    const result = await authenticateRequest(
      request(`Bearer ${token}`),
      "t",
      SESSION_ONLY
    );
    expect(await refusal(result)).toEqual({
      status: 403,
      body: expect.objectContaining({ error: "session_only" }),
    });
    expect(findUnique).not.toHaveBeenCalled();
    expect(session).not.toHaveBeenCalled();
  });

  it.each([
    ["revoked", row({ revokedAt: new Date("2026-12-01") })],
    ["expired", row({ expiresAt: NOW })],
    ["unknown", null],
  ])("says plainly when a token is %s", async (reason, found) => {
    findUnique.mockResolvedValue(found);
    const result = await authenticateRequest(request(`Bearer ${token}`), "t", {
      scope: "tasks:read",
    });
    expect(await refusal(result)).toEqual({
      status: 401,
      body: expect.objectContaining({ error: `token_${reason}` }),
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("doesn't look up something that can't be a token", async () => {
    const result = await authenticateRequest(request("Bearer sgw_short"), "t", {
      scope: "tasks:read",
    });
    expect((await refusal(result)).status).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("authenticateRequest with a session", () => {
  it("takes the browser's session on a session-only route", async () => {
    session.mockResolvedValue({ sub: "user-1" });
    await expect(
      authenticateRequest(request(), "t", SESSION_ONLY)
    ).resolves.toEqual({ userId: "user-1", via: "session" });
  });

  it("takes the session JWT ops mints, until ops moves to a token", async () => {
    session.mockResolvedValue({ sub: "user-1" });
    await expect(
      authenticateRequest(request("Bearer eyJhbGciOi.x.y"), "t", {
        scope: "tasks:read",
      })
    ).resolves.toEqual({ userId: "user-1", via: "session" });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("refuses with no session and no token", async () => {
    session.mockResolvedValue(null);
    const result = await authenticateRequest(request(), "t", {
      scope: "tasks:read",
    });
    expect("response" in result && result.response.status).toBe(401);
  });
});
