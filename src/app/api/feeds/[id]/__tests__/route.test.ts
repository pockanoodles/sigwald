/**
 * PATCH /api/feeds/:id writes only the columns a person edits, scoped to the
 * caller's own feeds. POST /api/feeds does the same for new feeds.
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { POST } from "../../route";
import { PATCH } from "../route";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/modules/gate", () =>
  jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
);
jest.mock("@/lib/prisma", () => ({
  prisma: { calendarFeed: { update: jest.fn(), create: jest.fn() } },
}));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const update = prisma.calendarFeed.update as jest.Mock;
const create = prisma.calendarFeed.create as jest.Mock;

function patch(body: unknown) {
  return PATCH(
    new NextRequest("http://localhost/api/feeds/f1", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "f1" }) }
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
});

describe("PATCH /api/feeds/:id", () => {
  it("passes only allow-listed keys to update", async () => {
    update.mockResolvedValue({ id: "f1" });
    await patch({
      name: "Work",
      role: "ADMIN",
      user: { update: { role: "ADMIN" } },
      userId: "other",
      accountId: "acc",
    });
    expect(update.mock.calls[0][0].data).toEqual({ name: "Work" });
  });

  it("scopes the update to the caller's userId", async () => {
    update.mockResolvedValue({ id: "f1" });
    await patch({ enabled: false, userId: "other" });
    expect(update.mock.calls[0][0].where).toEqual({ id: "f1", userId: "u1" });
  });

  it("answers 404 for a feed that isn't theirs", async () => {
    update.mockRejectedValue(
      Object.assign(new Error("nope"), { code: "P2025" })
    );
    const res = await patch({ enabled: true });
    expect(res.status).toBe(404);
  });

  it("still applies a normal edit", async () => {
    update.mockResolvedValue({ id: "f1", name: "Work", color: "#fff" });
    const res = await patch({ name: "Work", color: "#fff", enabled: true });
    expect(res.status).toBe(200);
    expect(update.mock.calls[0][0].data).toEqual({
      name: "Work",
      color: "#fff",
      enabled: true,
    });
  });
});

describe("POST /api/feeds", () => {
  it("creates with allow-listed keys and the caller's userId", async () => {
    create.mockResolvedValue({ id: "f2" });
    await POST(
      new NextRequest("http://localhost/api/feeds", {
        method: "POST",
        body: JSON.stringify({
          name: "Cal",
          url: "https://x/cal.ics",
          type: "ICAL",
          userId: "other",
          accountId: "acc",
          user: { connect: { id: "other" } },
        }),
      })
    );
    expect(create.mock.calls[0][0].data).toEqual({
      name: "Cal",
      url: "https://x/cal.ics",
      type: "ICAL",
      userId: "u1",
    });
  });
});

// A feed's URL and type say which module owns it (src/modules/functions.ts),
// so nobody forges or moves one by hand.
describe("a module's calendar can't be forged", () => {
  function post(body: unknown) {
    return POST(
      new NextRequest("http://localhost/api/feeds", {
        method: "POST",
        body: JSON.stringify(body),
      })
    );
  }

  it("refuses a new feed under a module's URL", async () => {
    const res = await post({ name: "Classes", url: "school:classes", type: "LOCAL" });
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a new feed of a module's own type", async () => {
    const res = await post({ name: "Classes", type: "SCHOOL" });
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses moving a feed under a module's URL", async () => {
    const res = await patch({ url: "work:job-1" });
    expect(res.status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it("still adds a person's own calendar", async () => {
    create.mockResolvedValue({ id: "f3" });
    const res = await post({ name: "Cal", url: "https://x/cal.ics", type: "ICAL" });
    expect(res.status).toBe(200);
  });
});
