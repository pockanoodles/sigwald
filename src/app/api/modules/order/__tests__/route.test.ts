/**
 * PUT /api/modules/order: the whole order in one transaction, or nothing.
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { PUT } from "../route";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    userModule: { findMany: jest.fn(), upsert: jest.fn((args) => args) },
    $transaction: jest.fn(async (ops: unknown[]) => ops),
  },
}));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

async function put(body: unknown) {
  return PUT(
    new NextRequest("http://localhost/api/modules/order", {
      method: "PUT",
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
  (prisma.userModule.findMany as jest.Mock).mockResolvedValue([
    { moduleId: "courses", enabled: true, position: 0, nickname: "School" },
  ]);
});

describe("PUT /api/modules/order", () => {
  it("writes every module's place in one transaction", async () => {
    const res = await put({ ids: ["work", "courses", "ladder"] });
    expect(res.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    const upserts = (prisma.userModule.upsert as jest.Mock).mock.calls.map(
      ([args]) => [args.where.userId_moduleId.moduleId, args.update.position]
    );
    expect(upserts).toEqual([
      ["work", 0],
      ["courses", 1],
      ["ladder", 2],
    ]);
  });

  it("only moves: a module's switch and nickname stay as they were", async () => {
    await put({ ids: ["work", "courses", "ladder"] });
    const courses = (prisma.userModule.upsert as jest.Mock).mock.calls
      .map(([args]) => args)
      .find((a) => a.where.userId_moduleId.moduleId === "courses");
    expect(courses.update).toEqual({ position: 1 });
    expect(courses.create).toMatchObject({ enabled: true, nickname: "School" });
  });

  it("refuses an order that leaves a module out or names one twice", async () => {
    for (const ids of [
      ["work", "courses"],
      ["work", "work", "ladder"],
      ["work", "courses", "people"],
      "work",
    ]) {
      const res = await put({ ids });
      expect(res.status).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
