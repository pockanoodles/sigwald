/**
 * The scheduler around a class, on any server zone: run under TZ=UTC and
 * TZ=Asia/Tokyo as well as the default. A New York student's Monday after
 * the 14 March 2027 DST change, work hours 9–17, ECON at 10:30–11:35 local.
 */
import { CalendarServiceImpl } from "@/services/scheduling/CalendarServiceImpl";
import { TimeSlotManagerImpl } from "@/services/scheduling/TimeSlotManager";
import type { AutoScheduleSettings, Task } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";

import { expandMeetings } from "@/lib/school/meetings";
import { prisma } from "@/lib/prisma";

import { openGate } from "@/modules/__tests__/test-gate";
import { ownedFeedPrefixes } from "@/modules/functions";

const TZ = "America/New_York";

const classes = expandMeetings(
  {
    code: "202730",
    timeZone: TZ,
    startsOn: "2027-03-15",
    endsOn: "2027-03-15",
    breaks: [],
  },
  [
    {
      id: "s1",
      crn: "30372",
      subject: "ECON",
      number: "1116",
      section: "03",
      title: "Principles of Microeconomics",
      instructor: null,
      meetings: [
        {
          id: "m1",
          days: [1],
          startTime: "10:30",
          endTime: "11:35",
          location: null,
          startsOn: null,
          endsOn: null,
        },
      ],
    },
  ]
).map((o) => ({
  id: o.key,
  feedId: "classes",
  title: o.title,
  start: o.start,
  end: o.end,
  allDay: false,
  status: "confirmed",
  transparency: "OPAQUE",
}));

const holiday = {
  id: "holiday",
  feedId: "google",
  title: "Someone's birthday",
  start: new Date("2027-03-15T04:00:00Z"),
  end: new Date("2027-03-16T04:00:00Z"),
  allDay: true,
  status: "confirmed",
  transparency: "OPAQUE",
};

const feedFindMany = jest.fn(async () => [{ id: "classes" }, { id: "google" }]);

jest.mock("@/lib/prisma", () => ({
  prisma: {
    task: { findMany: jest.fn(async () => []) },
    calendarFeed: { findMany: (...a: unknown[]) => feedFindMany(...(a as [])) },
    calendarEvent: {
      findMany: jest.fn(
        async ({ where }: { where: { feedId: { in: string[] } } }) =>
          [...classes, holiday].filter((e) =>
            where.feedId.in.includes(e.feedId)
          )
      ),
    },
  },
}));
jest.mock("@/modules/gate", () =>
  jest.requireActual("@/modules/__tests__/test-gate").mockGateModule()
);
jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const settings = {
  id: "s",
  userId: "u1",
  workDays: "[1,2,3,4,5]",
  workHourStart: 9,
  workHourEnd: 17,
  selectedCalendars: "[]",
  bufferMinutes: 15,
  highEnergyStart: null,
  highEnergyEnd: null,
  mediumEnergyStart: null,
  mediumEnergyEnd: null,
  lowEnergyStart: null,
  lowEnergyEnd: null,
  groupByProject: false,
  createdAt: new Date(),
  updatedAt: new Date(),
} as AutoScheduleSettings;

const task = {
  id: "t1",
  userId: "u1",
  title: "Problem set",
  duration: 75,
  dueDate: new Date("2027-03-16T03:59:00Z"),
  startDate: null,
  energyLevel: null,
  preferredTime: null,
  priority: null,
  projectId: null,
} as unknown as Task;

describe("auto-scheduling around a class", () => {
  it("offers only work-hour slots, none over the class, in New York time", async () => {
    const gate = openGate("u1", prisma);
    const manager = new TimeSlotManagerImpl(
      gate,
      settings,
      new CalendarServiceImpl(gate),
      TZ
    );
    const slots = await manager.findAvailableSlots(
      task,
      new Date("2027-03-15T04:00:00Z"), // Monday 00:00 EDT
      new Date("2027-03-16T04:00:00Z"),
      "u1"
    );

    expect(slots.length).toBeGreaterThan(0);
    const classStart = classes[0].start.getTime();
    const classEnd = classes[0].end.getTime();
    expect(formatInTimeZone(classes[0].start, TZ, "HH:mm")).toBe("10:30");
    for (const s of slots) {
      const local = formatInTimeZone(s.start, TZ, "HH:mm");
      const localEnd = formatInTimeZone(s.end, TZ, "HH:mm");
      expect(local >= "09:00").toBe(true);
      expect(localEnd <= "17:00").toBe(true);
      expect(s.end.getTime() - s.start.getTime()).toBe(75 * 60_000);
      const overlaps =
        s.start.getTime() < classEnd && s.end.getTime() > classStart;
      expect(overlaps).toBe(false);
    }
    // A 75-minute window exists that morning: 9:00–10:15 before the class.
    expect(
      slots.some((s) => formatInTimeZone(s.start, TZ, "HH:mm") === "09:00")
    ).toBe(true);
  });

  it("checks every enabled calendar plus the modules' own when none is chosen", async () => {
    expect(feedFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "u1",
          OR: [
            { enabled: true },
            {
              enabled: true,
              OR: ownedFeedPrefixes().map((p) => ({ url: { startsWith: p } })),
            },
          ],
        },
      })
    );
  });
});
