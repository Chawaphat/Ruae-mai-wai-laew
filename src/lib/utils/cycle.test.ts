import { describe, expect, it } from "vitest";
import { cycleMonthOf, cycleRange, cycleYearRange, formatRangeLabel } from "./date";

describe("pay-cycle months", () => {
  it("names the cycle after the month it ends in", () => {
    expect(cycleRange(2027, 1, 25)).toEqual({ from: "2026-12-25", to: "2027-01-25" });
    expect(cycleRange(2026, 3, 25)).toEqual({ from: "2026-02-25", to: "2026-03-25" });
  });
  it("start day 1 is the calendar month", () => {
    expect(cycleRange(2026, 5, 1)).toEqual({ from: "2026-05-01", to: "2026-06-01" });
    expect(cycleYearRange(2026, 1)).toEqual({ from: "2026-01-01", to: "2027-01-01" });
  });
  it("covers a year of cycles", () => {
    expect(cycleYearRange(2026, 25)).toEqual({ from: "2025-12-25", to: "2026-12-25" });
  });
  it("assigns dates to cycles", () => {
    expect(cycleMonthOf("2026-12-27", 25)).toEqual({ year: 2027, month: 1 });
    expect(cycleMonthOf("2026-12-24", 25)).toEqual({ year: 2026, month: 12 });
    expect(cycleMonthOf("2026-12-27", 1)).toEqual({ year: 2026, month: 12 });
  });
  it("labels with an inclusive last day", () => {
    expect(formatRangeLabel(cycleRange(2027, 1, 25))).toBe("25 December 2026 → 24 January 2027");
    expect(formatRangeLabel(cycleRange(2026, 3, 25))).toBe("25 February → 24 March 2026");
  });
});
