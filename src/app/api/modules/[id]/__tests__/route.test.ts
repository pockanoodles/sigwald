/**
 * PATCH /api/modules/:id against a parked module: refused for someone who has
 * never used it (even a move would save a row and offer it), allowed for
 * someone who has, so turning one off is never one-way.
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { MODULES } from "@/modules";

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

const parked = MODULES.find((m) => m.stage === "parked")!;
const beta = MODULES.find((m) => m.stage === "beta")!;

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
  it("won't turn on a parked module someone has never used", async () => {
    const res = await patch(parked.id, { on: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: "module_parked",
      module: parked.id,
    });
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });

  it("won't move one either, since that would save a row", async () => {
    const res = await patch(parked.id, { position: 3 });
    expect(res.status).toBe(409);
    expect(prisma.userModule.upsert).not.toHaveBeenCalled();
  });

  it("lets someone who has used it turn it back on", async () => {
    (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
      { moduleId: parked.id, enabled: false, position: 4 },
    ]);
    const res = await patch(parked.id, { on: true });
    expect(res.status).toBe(200);
    expect(prisma.userModule.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ moduleId: parked.id, enabled: true }),
      })
    );
    const { modules } = await res.json();
    expect(
      modules.find((m: { id: string }) => m.id === parked.id)
    ).toMatchObject({ saved: true });
  });

  it("turns on a module in beta for anyone", async () => {
    const res = await patch(beta.id, { on: true });
    expect(res.status).toBe(200);
    expect(prisma.userModule.upsert).toHaveBeenCalled();
  });
});
