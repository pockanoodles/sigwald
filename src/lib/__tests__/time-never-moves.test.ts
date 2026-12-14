/**
 * Times never move (the core's rule 10), whatever zone the server runs in.
 * A shift is an exact instant, stored as naive UTC like every timestamp, so
 * its hours are real elapsed time even across a DST change. A class is
 * wall-clock time in its term's zone ("10:30" on Mondays), so it stays at
 * 10:30 local on both sides of the change. Each check runs with the process
 * in UTC, New York and Tokyo.
 */
import { formatInTimeZone } from "date-fns-tz";

import { expandMeetings } from "@/lib/school/meetings";

import { hoursOf, spanOf } from "@/modules/work/hours";

const ZONES = ["UTC", "America/New_York", "Asia/Tokyo"];
const NY = "America/New_York";
const saved = process.env.TZ;
afterAll(() => {
  process.env.TZ = saved;
});

describe.each(ZONES)("with the server in %s", (zone) => {
  beforeEach(() => {
    process.env.TZ = zone;
  });

  it("keeps a shift across the spring change at its real length", () => {
    // 1:00 to 5:00 New York time on 14 March 2027: the clocks skip 2:00-3:00.
    const shift = {
      start: new Date("2027-03-14T06:00:00Z"),
      end: new Date("2027-03-14T09:00:00Z"),
      workedStart: null,
      workedEnd: null,
      dropped: false,
    };
    expect(hoursOf(shift)).toBe(3);
    expect(spanOf(shift).start.toISOString()).toBe("2027-03-14T06:00:00.000Z");
    expect(formatInTimeZone(spanOf(shift).end, NY, "HH:mm")).toBe("05:00");
  });

  it("keeps a class at its wall-clock time on both sides of the change", () => {
    const occurrences = expandMeetings(
      { code: "202730", timeZone: NY, startsOn: "2027-03-08", endsOn: "2027-03-15", breaks: [] },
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
    );
    expect(occurrences.map((o) => o.start.toISOString())).toEqual([
      "2027-03-08T15:30:00.000Z", // before the change: UTC-5
      "2027-03-15T14:30:00.000Z", // after: UTC-4
    ]);
    for (const o of occurrences) {
      expect(formatInTimeZone(o.start, NY, "EEE HH:mm")).toBe("Mon 10:30");
    }
  });
});
