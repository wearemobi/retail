import { describe, expect, it } from "vitest";
import { roundToCents } from "./quantity";

describe("roundToCents (SPEC-W259 / SPEC-WRTL24)", () => {
  it("rounds half-up symmetrically at 10^-4 scale", () => {
    expect(roundToCents(0)).toBe(0);
    expect(roundToCents(49)).toBe(0);
    expect(roundToCents(50)).toBe(100);
    expect(roundToCents(99)).toBe(100);
    expect(roundToCents(100)).toBe(100);
    expect(roundToCents(149)).toBe(100);
    expect(roundToCents(150)).toBe(200);
    expect(roundToCents(-49)).toBe(0);
    expect(roundToCents(-50)).toBe(-100);
    expect(roundToCents(-99)).toBe(-100);
    expect(roundToCents(-149)).toBe(-100);
    expect(roundToCents(-150)).toBe(-200);
  });

  it("rounds sub-cent residues to the nearest cent", () => {
    expect(roundToCents(156565)).toBe(156600);
    expect(roundToCents(156535)).toBe(156500);
    expect(roundToCents(-156565)).toBe(-156600);
    expect(roundToCents(-156535)).toBe(-156500);
  });

  it("normalizes negative zero and non-finite inputs to 0", () => {
    expect(Object.is(roundToCents(-0), 0)).toBe(true);
    expect(Object.is(roundToCents(-49), 0)).toBe(true);
    expect(roundToCents(Number.NaN)).toBe(0);
    expect(roundToCents(Number.POSITIVE_INFINITY)).toBe(0);
  });
});
