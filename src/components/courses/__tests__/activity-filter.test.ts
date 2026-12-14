import { isListed, selectionWhenUnseenOnly } from "../activity-filter";

const seen = { id: "seen", seenAt: "2026-12-13T20:00:00Z" };
const unseen = { id: "unseen", seenAt: null };

describe("Activity's Unseen only", () => {
  it("lists every row while it's off", () => {
    expect(isListed(seen, false, null)).toBe(true);
  });

  it("drops a seen row once it's on", () => {
    expect(isListed(seen, true, null)).toBe(false);
    expect(isListed(unseen, true, null)).toBe(true);
  });

  it("lets go of a seen row when it turns on, so it can't linger (12-13 bug)", () => {
    const selected = selectionWhenUnseenOnly([seen, unseen], "seen");
    expect(selected).toBeNull();
    expect(isListed(seen, true, selected)).toBe(false);
  });

  it("keeps an unseen selection when it turns on", () => {
    expect(selectionWhenUnseenOnly([seen, unseen], "unseen")).toBe("unseen");
  });

  it("keeps the row you're on after reading it turns it seen", () => {
    const readNow = { id: "unseen", seenAt: "2026-12-13T23:20:00Z" };
    expect(isListed(readNow, true, "unseen")).toBe(true);
    expect(isListed(readNow, true, "other")).toBe(false);
  });
});
