import { pickFields } from "../pick-fields";

describe("pickFields", () => {
  it("keeps only listed keys that are present", () => {
    expect(
      pickFields({ a: 1, b: 2, user: { update: {} } }, ["a", "c"] as const)
    ).toEqual({ a: 1 });
  });
  it("returns nothing for a non-object body", () => {
    expect(pickFields(null, ["a"])).toEqual({});
    expect(pickFields([1], ["a"])).toEqual({});
  });
});
