/**
 * PATCH /api/modules/:id: turns a module on or off, and answers 404 for an id
 * this build no longer ships (a cut module, or one that never existed).
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { PATCH } from "../route";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    userModule: { findMany: jest.fn(), upsert: jest.fn() },
  },
}));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

async function patch(id: string, body: unknown) {
  const res = await PATCH(
    new NextRequest(`http://localhost/api/modules/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
  if (!res) throw new Error("PATCH answered nothing");
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
  (prisma.userModule.findMany as jest.Mock).mockResolvedValue([]);
});

describe("PATCH /api/modules/:id", () => {
  it("turns a module on", async () => {
    const res = await patch("work", { on: true });
    expect(res.status).toBe(200);
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ moduleId: "work", enabled: true }),
      })
    );
    const { modules } = await res.json();
    expect(modules.map((m: { id: string }) => m.id)).toEqual([
      "ladder",
      "work",
      "courses",
    ]);
  });

  it("sets a nickname and keeps the module's other state", async () => {
    (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
      { moduleId: "courses", enabled: true, position: 2, nickname: null },
    ]);
    const res = await patch("courses", { nickname: "  School " });
    expect(res.status).toBe(200);
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { nickname: "School" } })
    );
  });

  it("clears a nickname sent empty", async () => {
    (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
      { moduleId: "courses", enabled: true, position: 0, nickname: "School" },
    ]);
    await patch("courses", { nickname: "" });
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ nickname: null }),
      })
    );
  });

  it("writes only the switch when only the switch changes", async () => {
    (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
      { moduleId: "courses", enabled: true, position: 0, nickname: "School" },
    ]);
    await patch("courses", { on: false });
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { enabled: false } })
    );
  });

  it("writes only the nickname on a rename, so a switch in flight survives", async () => {
    (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
      { moduleId: "courses", enabled: true, position: 0, nickname: null },
    ]);
    await patch("courses", { nickname: "School" });
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { nickname: "School" } })
    );
  });

  it("keeps a module's place when it's turned on", async () => {
    (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
      { moduleId: "work", enabled: false, position: 0, nickname: null },
    ]);
    await patch("work", { on: true });
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { enabled: true } })
    );
  });

  it("no longer takes a position: the order is PUT /api/modules/order's", async () => {
    const res = await patch("work", { position: 2 });
    expect(res.status).toBe(400);
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });

  it("answers 400 for a body that isn't an object", async () => {
    for (const body of [false, 1, "School", null]) {
      const res = await patch("courses", body);
      expect(res.status).toBe(400);
    }
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });

  it("refuses a nickname too long for the rail", async () => {
    const res = await patch("courses", { nickname: "x".repeat(40) });
    expect(res.status).toBe(400);
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });

  it("answers 404 for a module that was cut", async () => {
    for (const id of ["people", "code", "github"]) {
      const res = await patch(id, { on: true });
      expect(res.status).toBe(404);
    }
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });
});
