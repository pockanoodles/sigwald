import { expandMeetings } from "@/lib/school/meetings";

const term = {
  code: "202730",
  timeZone: "America/New_York",
  startsOn: "2027-01-13",
  endsOn: "2027-04-25",
  breaks: [
    { from: "2027-01-18", to: "2027-01-18", label: "MLK Day" },
    { from: "2027-03-08", to: "2027-03-14", label: "Spring break" },
  ],
};

const econ = {
  id: "s1",
  crn: "30372",
  subject: "ECON",
  number: "1116",
  section: "03",
  title: "Principles of Microeconomics",
  instructor: "Zhou, Nan",
  meetings: [
    {
      id: "m1",
      days: [1, 3, 4],
      startTime: "10:30",
      endTime: "11:35",
      location: "Science Engineering Complex 102",
      startsOn: null,
      endsOn: null,
    },
  ],
};

describe("expandMeetings", () => {
  const all = expandMeetings(term, [econ]);
  const on = (day: string) => all.filter((o) => o.day === day);

  it("starts on the term's first day and meets only on the pattern's days", () => {
    expect(all[0].day).toBe("2027-01-13"); // a Wednesday
    expect(on("2027-01-15")).toHaveLength(0); // Friday
    expect(on("2027-01-14")).toHaveLength(1); // Thursday
  });

  it("skips a one-day holiday and a break week", () => {
    expect(on("2027-01-18")).toHaveLength(0);
    for (const d of ["2027-03-08", "2027-03-10", "2027-03-11"]) {
      expect(on(d)).toHaveLength(0);
    }
    expect(on("2027-03-15")).toHaveLength(1);
  });

  it("keeps 10:30 local on both sides of the 14 March DST change", () => {
    // EST is UTC-5, EDT is UTC-4.
    expect(on("2027-03-04")[0].start.toISOString()).toBe(
      "2027-03-04T15:30:00.000Z"
    );
    expect(on("2027-03-15")[0].start.toISOString()).toBe(
      "2027-03-15T14:30:00.000Z"
    );
    expect(on("2027-03-15")[0].end.toISOString()).toBe(
      "2027-03-15T15:35:00.000Z"
    );
  });

  it("ends on the term's last day of classes", () => {
    expect(all[all.length - 1].day <= "2027-04-25").toBe(true);
    expect(on("2027-04-22")).toHaveLength(1);
  });

  it("names each occurrence by its section and keys it by meeting and day", () => {
    expect(on("2027-01-13")[0]).toMatchObject({
      key: "class:m1:2027-01-13",
      title: "ECON 1116 · Principles of Microeconomics",
      location: "Science Engineering Complex 102",
    });
  });

  it("honours a meeting's own dates", () => {
    const short = expandMeetings(term, [
      {
        ...econ,
        meetings: [
          { ...econ.meetings[0], startsOn: "2027-02-01", endsOn: "2027-02-03" },
        ],
      },
    ]);
    expect(short.map((o) => o.day)).toEqual(["2027-02-01", "2027-02-03"]);
  });
});
