import {
  type ReminderRules,
  type ReminderSnapshot,
  inQuietHours,
  planReminders,
} from "@/modules/reminders/plan";

const NY = "America/New_York";
/** 2 Dec 2026 at a New York time. */
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 2, h + 5, m));
};

const RULES: ReminderRules = {
  morningAt: "07:30",
  headsUpHours: 3,
  quietStart: "22:00",
  quietEnd: "07:00",
  dailyMax: 6,
};

function snap(
  now: Date,
  over: Partial<ReminderSnapshot> = {}
): ReminderSnapshot {
  return {
    now,
    timeZone: NY,
    top: { id: "t1", title: "Problem set 4", due: at("23:59") },
    dueToday: 3,
    upcoming: [],
    sent: new Set(),
    sentToday: 0,
    ...over,
  };
}

describe("the morning note", () => {
  it("names the task to start and how many more are due today", () => {
    const [r] = planReminders(RULES, snap(at("07:45")));
    expect(r).toMatchObject({
      key: "morning:2026-12-02",
      kind: "morning",
      taskId: null,
    });
    expect(r.body).toBe(
      "First: Problem set 4 (due Wed 11:59 PM). 2 more due today."
    );
  });

  it("isn't sent before its time, twice, or hours late", () => {
    expect(planReminders(RULES, snap(at("07:15")))).toEqual([]);
    expect(
      planReminders(
        RULES,
        snap(at("08:00"), { sent: new Set(["morning:2026-12-02"]) })
      )
    ).toEqual([]);
    expect(planReminders(RULES, snap(at("11:00")))).toEqual([]);
  });

  it("says nothing on a day with nothing to do", () => {
    expect(
      planReminders(RULES, snap(at("07:45"), { top: null, dueToday: 0 }))
    ).toEqual([]);
  });

  it("is off when it has no time", () => {
    expect(
      planReminders({ ...RULES, morningAt: null }, snap(at("07:45")))
    ).toEqual([]);
  });
});

describe("a heads-up", () => {
  const upcoming = [
    { id: "a", title: "Submit form", due: at("17:00"), wholeDay: false },
    { id: "b", title: "Renew books", due: at("23:59"), wholeDay: true },
    { id: "c", title: "Lab report", due: at("21:00"), wholeDay: false },
  ];

  it("comes once before a deadline with a time, and never for a whole day", () => {
    const planned = planReminders(RULES, snap(at("14:30"), { upcoming }));
    expect(planned.map((r) => [r.key, r.title, r.body])).toEqual([
      ["due:a:2026-12-02T22:00:00.000Z", "Due 5:00 PM", "Submit form"],
    ]);
    expect(
      planReminders(
        RULES,
        snap(at("14:45"), { upcoming, sent: new Set([planned[0].key]) })
      )
    ).toEqual([]);
  });

  it("comes again when the deadline moves", () => {
    const moved = [{ ...upcoming[0], due: at("17:30") }];
    const planned = planReminders(
      RULES,
      snap(at("15:00"), {
        upcoming: moved,
        sent: new Set(["due:a:2026-12-02T22:00:00.000Z"]),
      })
    );
    expect(planned.map((r) => r.key)).toEqual([
      "due:a:2026-12-02T22:30:00.000Z",
    ]);
  });

  it("is off at 0 hours", () => {
    expect(
      planReminders(
        { ...RULES, headsUpHours: 0 },
        snap(at("14:30"), { upcoming })
      )
    ).toEqual([]);
  });
});

describe("limits", () => {
  it("sends nothing in quiet hours, even past midnight", () => {
    const late = {
      ...snap(at("06:30")),
      top: { id: "t", title: "x", due: null },
    };
    expect(planReminders({ ...RULES, morningAt: "06:00" }, late)).toEqual([]);
  });

  it("stops at the day's limit", () => {
    const upcoming = [
      { id: "a", title: "A", due: at("16:00"), wholeDay: false },
      { id: "b", title: "B", due: at("16:30"), wholeDay: false },
    ];
    const planned = planReminders(
      { ...RULES, dailyMax: 3 },
      snap(at("14:00"), { upcoming, sentToday: 2 })
    );
    expect(planned.map((r) => r.body)).toEqual(["A"]);
  });

  it("reads quiet hours that run past midnight, and ones that don't", () => {
    expect(inQuietHours(23 * 60, "22:00", "07:00")).toBe(true);
    expect(inQuietHours(6 * 60, "22:00", "07:00")).toBe(true);
    expect(inQuietHours(12 * 60, "22:00", "07:00")).toBe(false);
    expect(inQuietHours(13 * 60, "12:00", "14:00")).toBe(true);
    expect(inQuietHours(13 * 60, null, null)).toBe(false);
  });
});
