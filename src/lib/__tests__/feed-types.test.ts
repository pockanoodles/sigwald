import { isReadOnlyFeed } from "@/lib/feed-types";

describe("isReadOnlyFeed", () => {
  it("refuses changes to iCal subscriptions", () => {
    expect(isReadOnlyFeed({ type: "ICAL", url: "https://x/cal.ics" })).toBe(true);
  });

  // A class moves by changing its meeting, never its event.
  it("refuses changes to a module's projection (School's classes)", () => {
    expect(isReadOnlyFeed({ type: "SCHOOL", url: "school:classes" })).toBe(true);
  });

  // A deny-list: the module-owned LOCAL feeds (Work's shifts) keep their writes,
  // which upstream's allow-list of GOOGLE/OUTLOOK/CALDAV would have taken away.
  it.each(["GOOGLE", "OUTLOOK", "CALDAV", "LOCAL"])("leaves %s writable", (type) => {
    expect(isReadOnlyFeed({ type })).toBe(false);
  });

  it("leaves Work's LOCAL shift calendar writable", () => {
    expect(isReadOnlyFeed({ type: "LOCAL", url: "work:job-1" })).toBe(false);
  });

  it("leaves a feed with no type writable", () => {
    expect(isReadOnlyFeed({ type: null })).toBe(false);
    expect(isReadOnlyFeed({})).toBe(false);
  });
});
