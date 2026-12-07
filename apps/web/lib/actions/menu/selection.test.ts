import { describe, expect, it } from "vitest";

import { validateItemSelections, validateSelection, type SelectionRule } from "./selection";

const ids = ["m1", "m2", "m3", "m4"] as const;
const required: SelectionRule = { minSelect: 1, maxSelect: 1, modifierIds: ids }; // single choice
const optionalMulti: SelectionRule = { minSelect: 0, maxSelect: 3, modifierIds: ids };
const exactTwo: SelectionRule = { minSelect: 2, maxSelect: 2, modifierIds: ids };

describe("a required single choice (min 1, max 1)", () => {
  it("takes exactly one", () => {
    expect(validateSelection(required, ["m2"])).toEqual({ ok: true });
  });
  it("refuses none (under)", () => {
    expect(validateSelection(required, [])).toEqual({ ok: false, problem: "too_few" });
  });
  it("refuses two (over)", () => {
    expect(validateSelection(required, ["m1", "m2"])).toEqual({ ok: false, problem: "too_many" });
  });
});

describe("an optional multi choice (min 0, max 3)", () => {
  it.each([[[]], [["m1"]], [["m1", "m2"]], [["m1", "m2", "m3"]]])("takes %j", (picked) => {
    expect(validateSelection(optionalMulti, picked)).toEqual({ ok: true });
  });
  it("refuses a fourth (over)", () => {
    expect(validateSelection(optionalMulti, ["m1", "m2", "m3", "m4"])).toEqual({
      ok: false,
      problem: "too_many",
    });
  });
});

describe("a group with equal bounds (min 2, max 2)", () => {
  it("wants exactly two", () => {
    expect(validateSelection(exactTwo, ["m1", "m2"])).toEqual({ ok: true });
    expect(validateSelection(exactTwo, ["m1"])).toEqual({ ok: false, problem: "too_few" });
    expect(validateSelection(exactTwo, ["m1", "m2", "m3"])).toEqual({
      ok: false,
      problem: "too_many",
    });
  });
});

describe("what counts as a pick", () => {
  it("refuses the same modifier twice, so a duplicate can't fill a minimum", () => {
    expect(validateSelection(exactTwo, ["m1", "m1"])).toEqual({ ok: false, problem: "duplicate" });
  });
  it("refuses a modifier that isn't in the group (or is inactive)", () => {
    expect(validateSelection(required, ["other"])).toEqual({
      ok: false,
      problem: "unknown_modifier",
    });
  });
  it("does not mutate its input", () => {
    const picked = Object.freeze(["m1"]);
    expect(validateSelection(required, picked)).toEqual({ ok: true });
  });
});

describe("a whole item", () => {
  const groups = new Map<string, SelectionRule>([
    ["spice", required],
    ["extras", optionalMulti],
  ]);

  it("passes when every group fits, and an optional group may be left out", () => {
    expect(validateItemSelections(groups, new Map([["spice", ["m1"]]]))).toEqual({ ok: true });
  });
  it("fails a required group that was left out", () => {
    expect(validateItemSelections(groups, new Map([["extras", ["m1"]]]))).toEqual({
      ok: false,
      problems: [{ groupId: "spice", problem: "too_few" }],
    });
  });
  it("reports every problem, and a group the item doesn't have", () => {
    const result = validateItemSelections(
      groups,
      new Map([
        ["spice", ["m1", "m2"]],
        ["extras", ["m1", "m2", "m3", "m4"]],
        ["ghost", ["m1"]],
      ]),
    );
    expect(result).toEqual({
      ok: false,
      problems: [
        { groupId: "ghost", problem: "unknown_group" },
        { groupId: "spice", problem: "too_many" },
        { groupId: "extras", problem: "too_many" },
      ],
    });
  });
  it("passes an item with no groups", () => {
    expect(validateItemSelections(new Map(), new Map())).toEqual({ ok: true });
  });
});
