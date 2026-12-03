/**
 * The Reminders job: it claims a reminder before sending it, gives the claim
 * back when the send clearly failed (so the next tick tries again), and keeps
 * it when the send may have arrived (so nobody gets it twice).
 */
import { sendReminder } from "@/lib/notify/send";
import { prisma } from "@/lib/prisma";
import { buildFocusQueueCore } from "@/lib/sigwald/focus-queue-core";

import { runReminders } from "@/modules/reminders/run";

jest.mock("@/lib/notify/send", () => ({ sendReminder: jest.fn() }));
jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock("@/lib/date-utils", () => ({
  ...jest.requireActual("@/lib/date-utils"),
  // 2 Dec 2026, 14:30 in New York.
  newDate: () => new Date("2026-12-02T19:30:00.000Z"),
}));
const DUE = new Date("2026-12-02T22:00:00.000Z");
jest.mock("@/lib/sigwald/focus-queue-core", () => ({
  buildFocusQueueCore: jest.fn(async () => {
    const task = {
      id: "t1",
      title: "Submit form",
      dueDate: new Date("2026-12-02T22:00:00.000Z"),
      slipped: false,
    };
    return {
      timeZone: "America/New_York",
      ordered: [task],
      filtered: [task],
      rests: new Map(),
      rows: [
        {
          id: "t1",
          source: null,
          aimBy: null,
          dueDate: new Date("2026-12-02T22:00:00.000Z"),
        },
      ],
    };
  }),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    reminderSettings: { findUnique: jest.fn(), update: jest.fn() },
    reminderSent: {
      deleteMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({}),
    },
  },
}));

const SETTINGS = {
  userId: "u1",
  channel: "ntfy",
  target: "https://ntfy.sh/abc-123",
  token: null,
  morningAt: null,
  headsUpHours: 3,
  quietStart: "22:00",
  quietEnd: "07:00",
  dailyMax: 6,
};
const KEY = `due:t1:${DUE.toISOString()}`;

beforeEach(() => {
  jest.clearAllMocks();
  (prisma.reminderSettings.findUnique as jest.Mock).mockResolvedValue(SETTINGS);
  (prisma.reminderSent.create as jest.Mock).mockResolvedValue({});
});

describe("the Reminders job", () => {
  it("does nothing until it knows where to send", async () => {
    (prisma.reminderSettings.findUnique as jest.Mock).mockResolvedValue(null);
    expect(await runReminders("u1")).toBe(0);
    expect(sendReminder).not.toHaveBeenCalled();
  });

  it("claims the heads-up, sends it with a link to the task, and keeps the claim", async () => {
    (sendReminder as jest.Mock).mockResolvedValue({ ok: true });
    expect(await runReminders("u1")).toBe(1);
    expect(prisma.reminderSent.create).toHaveBeenCalledWith({
      data: { userId: "u1", key: KEY },
    });
    const [, message] = (sendReminder as jest.Mock).mock.calls[0];
    expect(message).toMatchObject({
      title: "Due 5:00 PM",
      body: "Submit form",
    });
    expect(message.url).toContain("/focus?task=t1");
    expect(prisma.reminderSent.deleteMany).toHaveBeenCalledTimes(1); // only the month's pruning
  });

  it("gives the claim back when the send clearly failed", async () => {
    (sendReminder as jest.Mock).mockResolvedValue({
      ok: false,
      unsure: false,
      error: "Nothing is at that address any more.",
    });
    expect(await runReminders("u1")).toBe(0);
    expect(prisma.reminderSent.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", key: KEY },
    });
    expect(prisma.reminderSettings.update).toHaveBeenCalledWith({
      where: { userId: "u1" },
      data: { lastError: "Nothing is at that address any more." },
    });
  });

  it("keeps the claim when the send may have arrived", async () => {
    (sendReminder as jest.Mock).mockResolvedValue({
      ok: false,
      unsure: true,
      error: "It took too long to answer.",
    });
    await runReminders("u1");
    expect(prisma.reminderSent.deleteMany).not.toHaveBeenCalledWith({
      where: { userId: "u1", key: KEY },
    });
  });

  it("never names late work in the morning note", async () => {
    (prisma.reminderSettings.findUnique as jest.Mock).mockResolvedValue({
      ...SETTINGS,
      morningAt: "14:00",
      headsUpHours: 0,
    });
    const late = {
      id: "old",
      title: "Yesterday's task",
      dueDate: new Date("2026-12-01T22:00:00.000Z"),
      slipped: true,
    };
    const today = {
      id: "t2",
      title: "Read chapter 6",
      dueDate: new Date("2026-12-03T04:59:59.999Z"),
      slipped: false,
    };
    (buildFocusQueueCore as jest.Mock).mockResolvedValueOnce({
      timeZone: "America/New_York",
      ordered: [late, today],
      filtered: [late, today],
      rests: new Map(),
      rows: [],
    });
    (sendReminder as jest.Mock).mockResolvedValue({ ok: true });
    await runReminders("u1");
    const [, message] = (sendReminder as jest.Mock).mock.calls[0];
    expect(message.body).toMatch(/^First: Read chapter 6/);
  });

  it("doesn't send what another tick already claimed", async () => {
    (prisma.reminderSent.create as jest.Mock).mockRejectedValue(
      new Error("Unique constraint failed")
    );
    expect(await runReminders("u1")).toBe(0);
    expect(sendReminder).not.toHaveBeenCalled();
  });
});
