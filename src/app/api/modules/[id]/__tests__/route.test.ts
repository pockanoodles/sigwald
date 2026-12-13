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

  it("answers 404 for a module that was cut", async () => {
    for (const id of ["people", "code", "github"]) {
      const res = await patch(id, { on: true });
      expect(res.status).toBe(404);
    }
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });
});
