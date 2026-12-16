import { describe, expect, it } from "vitest";
import { remainingSatang, toRpcPayload, validateDrafts, type DraftAllocation } from "./allocations";

const t = (id: string, amountSatang: number): DraftAllocation => ({ treatmentId: id, categoryId: null, amountSatang });
const p = (categoryId: string | null, amountSatang: number): DraftAllocation => ({ treatmentId: null, categoryId, amountSatang });

describe("validateDrafts", () => {
  it("accepts a split between a treatment and a personal slice", () => {
    expect(validateDrafts(100000, 0, [t("a", 60000), p("gift", 40000)])).toBeNull();
  });
  it("accepts a partial allocation and reports the rest", () => {
    const d = [t("a", 4000)];
    expect(validateDrafts(10000, 0, d)).toBeNull();
    expect(remainingSatang(10000, 0, d)).toBe(6000);
  });
  it("rejects more than the transaction amount", () => {
    expect(validateDrafts(10000, 0, [t("a", 10001)])).toBe("OVER_AVAILABLE");
  });
  it("counts money already used by shared expenses", () => {
    expect(validateDrafts(10000, 6000, [t("a", 4001)])).toBe("OVER_AVAILABLE");
    expect(validateDrafts(10000, 6000, [t("a", 4000)])).toBeNull();
  });
  it("rejects duplicates and non-positive amounts", () => {
    expect(validateDrafts(10000, 0, [t("a", 100), t("a", 100)])).toBe("DUPLICATE");
    expect(validateDrafts(10000, 0, [p(null, 100), p(null, 100)])).toBe("DUPLICATE");
    expect(validateDrafts(10000, 0, [t("a", 0)])).toBe("NON_POSITIVE");
    expect(validateDrafts(10000, 0, [t("a", 0.5)])).toBe("NON_POSITIVE");
  });
});

describe("toRpcPayload", () => {
  it("sends decimal amounts and drops the category of treatment slices", () => {
    expect(toRpcPayload([{ treatmentId: "a", categoryId: "x", amountSatang: 6050 }, p("gift", 40000)])).toEqual([
      { treatment_id: "a", category_id: null, amount: 60.5 },
      { treatment_id: null, category_id: "gift", amount: 400 },
    ]);
  });
});
