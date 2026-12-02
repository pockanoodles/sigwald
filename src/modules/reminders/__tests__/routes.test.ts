/**
 * Saving reminder settings: a saved ntfy token stays with the server it was
 * made for, and is never carried to a different one.
 */
import { NextRequest } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

import { putReminderSettings } from "@/modules/reminders/routes";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/modules/api", () => ({
  moduleOffResponse: jest.fn(async () => null),
}));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    reminderSettings: {
      findUnique: jest.fn(),
      upsert: jest.fn(async ({ create }) => create),
    },
  },
}));

const TIMES = {
  channel: "ntfy",
  morningAt: "07:30",
  headsUpHours: 3,
  quietStart: "22:00",
  quietEnd: "07:00",
  dailyMax: 6,
};

function put(body: unknown) {
  return putReminderSettings(
    new NextRequest("http://localhost/api/sigwald/reminders", {
      method: "PUT",
      body: JSON.stringify(body),
    })
  );
}

const savedToken = () =>
  (prisma.reminderSettings.upsert as jest.Mock).mock.calls[0][0].update.token;

beforeEach(() => {
  jest.clearAllMocks();
  (authenticateRequest as jest.Mock).mockResolvedValue({ userId: "u1" });
  (prisma.reminderSettings.findUnique as jest.Mock).mockResolvedValue({
    channel: "ntfy",
    target: "https://ntfy.example.org/old-topic",
    token: "tk_secret",
  });
});

describe("saving reminder settings", () => {
  it("forgets the token when the address moves to another server", async () => {
    const res = (await put({ ...TIMES, target: "https://ntfy.sh/new-topic" }))!;
    expect(res.status).toBe(200);
    expect(savedToken()).toBeNull();
  });

  it("keeps the token for a new topic on the same server", async () => {
    await put({ ...TIMES, target: "https://ntfy.example.org/new-topic" });
    expect(savedToken()).toBe("tk_secret");
  });

  it("takes a new token sent with a new server", async () => {
    await put({
      ...TIMES,
      target: "https://ntfy.sh/new-topic",
      token: "tk_new",
    });
    expect(savedToken()).toBe("tk_new");
  });

  it("refuses an address that isn't https", async () => {
    const res = (await put({ ...TIMES, target: "http://ntfy.sh/x" }))!;
    expect(res.status).toBe(400);
    expect(prisma.reminderSettings.upsert).not.toHaveBeenCalled();
  });
});
