import { describe, expect, it } from "vitest";
import { equalSplit, validateShares } from "./split";

describe("equalSplit", () => {
  it("splits evenly", () => expect(equalSplit(30000, 3)).toEqual([10000, 10000, 10000]));
  it("hands the remainder out one satang at a time", () => {
    const shares = equalSplit(10001, 2);
    expect(shares).toEqual([5001, 5000]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10001);
  });
  it("always sums to the total", () => {
    for (const [total, n] of [[10000, 3], [99999, 7], [1, 4], [0, 2]]) {
      expect(equalSplit(total, n).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
  it("rejects bad input", () => expect(equalSplit(100, 0)).toEqual([]));
});

describe("validateShares", () => {
  it("accepts shares that sum to the total", () => expect(validateShares(10000, [4000, 6000])).toBeNull());
  it("accepts a zero share", () => expect(validateShares(10000, [0, 10000])).toBeNull());
  it("rejects a wrong sum", () => expect(validateShares(10000, [4000, 5000])).toBe("SUM_MISMATCH"));
  it("rejects negatives", () => expect(validateShares(10000, [12000, -2000])).toMatch(/negative/));
  it("rejects a single participant", () => expect(validateShares(10000, [10000])).toMatch(/at least one other/));
  it("rejects blanks", () => expect(validateShares(10000, [null, 10000])).toMatch(/valid amount/));
});
