import { delayUntil } from "@/lib/sigwald/delay";

const NY = "America/New_York";

describe("delayUntil", () => {
  it("rests the plain four hours when that ends inside the work day", () => {
    // 10:00 EST → 14:00, before 17:00.
    expect(delayUntil(new Date("2027-01-13T15:00:00Z"), NY, 9, 17)).toBeNull();
  });

  it("goes to tomorrow's work start when four hours would pass the end of work", () => {
    // 16:00 EST → 20:00, past 17:00 → Thursday 09:00 EST.
    expect(
      delayUntil(new Date("2027-01-13T21:00:00Z"), NY, 9, 17)?.toISOString()
    ).toBe("2027-01-14T14:00:00.000Z");
  });

  it("does the same late at night, in local days", () => {
    // 23:30 EST Wednesday is 04:30 UTC Thursday; tomorrow is still Thursday local.
    expect(
      delayUntil(new Date("2027-01-14T04:30:00Z"), NY, 9, 17)?.toISOString()
    ).toBe("2027-01-14T14:00:00.000Z");
  });

  it("lands on tomorrow's local morning across the DST change", () => {
    // Sat 13 March 16:00 EST → Sun 14 March 09:00 EDT (13:00 UTC).
    expect(
      delayUntil(new Date("2027-03-13T21:00:00Z"), NY, 9, 17)?.toISOString()
    ).toBe("2027-03-14T13:00:00.000Z");
  });
});
