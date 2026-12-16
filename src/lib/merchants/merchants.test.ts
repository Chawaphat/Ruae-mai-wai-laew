import { describe, expect, it } from "vitest";
import { applyAutoCategories, type AutoMerchantRule } from "./auto-categorize";
import { merchantKey } from "./normalize";
import type { ReviewTransaction } from "@/types";

function row(over: Partial<ReviewTransaction> & { id: string; description: string }): ReviewTransaction {
  return {
    date: "2026-01-01",
    time: null,
    type: "EXPENSE",
    amountSatang: 1000,
    balanceSatang: null,
    categoryId: null,
    selected: false,
    ...over,
  };
}

describe("merchantKey", () => {
  it("ignores case, surrounding and repeated whitespace", () => {
    expect(merchantKey("  7-ELEVEN   Branch 1 ")).toBe("7-eleven branch 1");
    expect(merchantKey("7-eleven\tbranch 1")).toBe(merchantKey("7-ELEVEN BRANCH 1"));
  });

  it("normalizes Unicode width/compatibility forms", () => {
    expect(merchantKey("ＳＨＯＰＥＥ　ＦＯＯＤ")).toBe("shopee food");
  });

  it("does not merge different branches, accounts or names", () => {
    expect(merchantKey("7-ELEVEN BRANCH 1")).not.toBe(merchantKey("7-ELEVEN BRANCH 2"));
    expect(merchantKey("PromptPay x1234 นาย เอ")).not.toBe(merchantKey("PromptPay x5678 นาย เอ"));
    expect(merchantKey("7-11")).not.toBe(merchantKey("7-ELEVEN"));
    expect(merchantKey("จ่ายบิล LINE Pay")).not.toBe(merchantKey("LINE Pay"));
  });

  it("handles empty input", () => {
    expect(merchantKey("   ")).toBe("");
    expect(merchantKey(null)).toBe("");
  });
});

describe("applyAutoCategories", () => {
  const food = "cat-food";
  const rule = (over: Partial<AutoMerchantRule> = {}): AutoMerchantRule => ({
    transaction_type: "EXPENSE",
    normalized_name: "7-eleven branch 1",
    category_id: food,
    auto_categorize: true,
    ...over,
  });

  it("assigns the category when Auto is ON, tolerating formatting differences", () => {
    const { rows, applied } = applyAutoCategories([row({ id: "a", description: " 7-ELEVEN  Branch 1" })], [rule()]);
    expect(applied).toBe(1);
    expect(rows[0]).toMatchObject({ categoryId: food, autoCategorized: true });
  });

  it("leaves rows uncategorized when Auto is OFF, even if the merchant has a category", () => {
    const { rows, applied } = applyAutoCategories([row({ id: "a", description: "7-eleven branch 1" })], [rule({ auto_categorize: false })]);
    expect(applied).toBe(0);
    expect(rows[0].categoryId).toBeNull();
  });

  it("does nothing when the merchant has no category", () => {
    const { applied } = applyAutoCategories([row({ id: "a", description: "7-eleven branch 1" })], [rule({ category_id: null })]);
    expect(applied).toBe(0);
  });

  it("never overwrites a category that is already set", () => {
    const { rows, applied } = applyAutoCategories([row({ id: "a", description: "7-eleven branch 1", categoryId: "manual" })], [rule()]);
    expect(applied).toBe(0);
    expect(rows[0].categoryId).toBe("manual");
  });

  it("does not apply across transaction types or similar-looking descriptions", () => {
    const { applied } = applyAutoCategories(
      [row({ id: "a", description: "7-eleven branch 1", type: "INCOME" }), row({ id: "b", description: "7-eleven branch 2" })],
      [rule()],
    );
    expect(applied).toBe(0);
  });
});
