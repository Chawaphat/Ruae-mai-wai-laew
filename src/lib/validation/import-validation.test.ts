import { describe, expect, it } from "vitest";
import { validateReviewRows } from "./import-validation";
import type { Category, ReviewTransaction } from "@/types";

const catId = "11111111-1111-4111-8111-111111111111";
const categories: Category[] = [{ id: catId, user_id: "u", name: "Food", type: "EXPENSE", icon: null, color: null, is_monthly: false, is_saving: false, created_at: "" }];
const base: ReviewTransaction = {
  id: "r1",
  date: "2026-11-05",
  time: "10:00",
  description: "Coffee",
  type: "EXPENSE",
  amountSatang: 1000,
  balanceSatang: 5000,
  categoryId: null,
  selected: false,
};

describe("validateReviewRows", () => {
  it("accepts valid rows, with or without a category", () => {
    expect(validateReviewRows([base, { ...base, id: "r2", categoryId: catId }], categories).valid).toBe(true);
  });
  it("rejects an empty import", () => {
    expect(validateReviewRows([], categories).valid).toBe(false);
  });
  it("rejects bad dates, zero amounts and empty descriptions", () => {
    const result = validateReviewRows(
      [{ ...base, date: "2026-02-31" }, { ...base, id: "r2", amountSatang: 0 }, { ...base, id: "r3", description: "  " }],
      categories,
    );
    expect(result.valid).toBe(false);
    expect(Object.keys(result.errors).sort()).toEqual(["r1", "r2", "r3"]);
  });
  it("rejects a category whose type does not match the transaction", () => {
    const result = validateReviewRows([{ ...base, type: "INCOME", categoryId: catId }], categories);
    expect(result.valid).toBe(false);
    expect(result.errors.r1[0]).toMatch(/EXPENSE/);
  });
  it("rejects an unknown category", () => {
    expect(validateReviewRows([{ ...base, categoryId: "22222222-2222-4222-8222-222222222222" }], categories).valid).toBe(false);
  });
});
