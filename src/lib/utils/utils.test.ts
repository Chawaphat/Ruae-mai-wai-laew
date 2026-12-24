import { describe, expect, it } from "vitest";
import { numericToSatang, parseMoneyToSatang, parseUserAmountToSatang, satangToDecimalString } from "./money";
import { isValidIsoDate, monthRange } from "./date";
import { splitNewTransactions } from "./duplicates";
import { applyBulkCategory, clearSelection, selectAll, setRowCategory } from "./bulk-categorize";
import { breakdownByCategory, monthlyTrend, summarize } from "./summary";
import type { Category, ReviewTransaction } from "@/types";

describe("money", () => {
  it("parses statement amounts exactly", () => {
    expect(parseMoneyToSatang("1,899.21")).toBe(189921);
    expect(parseMoneyToSatang("0.10")).toBe(10);
    expect(parseMoneyToSatang("12")).toBeNull();
    expect(parseMoneyToSatang("1,89.21")).toBeNull();
  });
  it("round-trips decimals without float error", () => {
    expect(numericToSatang(0.1 + 0.2)).toBe(30);
    expect(satangToDecimalString(5)).toBe("0.05");
    expect(satangToDecimalString(189921)).toBe("1899.21");
    expect(satangToDecimalString(-150)).toBe("-1.50");
  });
  it("parses user input strictly", () => {
    expect(parseUserAmountToSatang("1,234.5")).toBe(123450);
    expect(parseUserAmountToSatang("1.234")).toBeNull();
    expect(parseUserAmountToSatang("abc")).toBeNull();
  });
});

describe("date", () => {
  it("validates real calendar dates", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(monthRange(2026, 12)).toEqual({ from: "2026-12-01", to: "2027-01-01" });
    expect(monthRange(2026, 2)).toEqual({ from: "2026-02-01", to: "2026-03-01" });
  });
});

const cat = (id: string, type: "INCOME" | "EXPENSE", name = id): Category => ({
  id,
  type,
  name,
  user_id: "u",
  icon: null,
  color: null,
  is_monthly: false, is_saving: false,
  created_at: "",
});

const row = (id: string, type: "INCOME" | "EXPENSE", selected = false): ReviewTransaction => ({
  id,
  date: "2026-11-01",
  time: null,
  description: id,
  type,
  amountSatang: 100,
  balanceSatang: null,
  categoryId: null,
  selected,
});

describe("bulk categorization", () => {
  const food = cat("food", "EXPENSE", "Food");
  const rows = [row("a", "EXPENSE", true), row("b", "INCOME", true), row("c", "EXPENSE", false)];

  it("applies only to selected rows of the matching type and reports skipped ones", () => {
    const result = applyBulkCategory(rows, food);
    expect(result.applied).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.rows.map((r) => r.categoryId)).toEqual(["food", null, null]);
  });
  it("clears categories on selected rows when given null", () => {
    const withCat = rows.map((r) => ({ ...r, categoryId: "food" }));
    expect(applyBulkCategory(withCat, null).rows.map((r) => r.categoryId)).toEqual([null, null, "food"]);
  });
  it("refuses a wrong-type category on a single row", () => {
    expect(setRowCategory(rows, "b", food)[1].categoryId).toBeNull();
    expect(setRowCategory(rows, "a", food)[0].categoryId).toBe("food");
  });
  it("selects all and clears selection", () => {
    expect(selectAll(rows).every((r) => r.selected)).toBe(true);
    expect(clearSelection(rows).some((r) => r.selected)).toBe(false);
  });
});

describe("summaries", () => {
  const tx = [
    { transaction_date: "2026-11-01", transaction_type: "INCOME" as const, amount: 1000, category_id: "sal" },
    { transaction_date: "2026-11-02", transaction_type: "EXPENSE" as const, amount: "300.10", category_id: "food" },
    { transaction_date: "2026-11-03", transaction_type: "EXPENSE" as const, amount: 100, category_id: null },
    { transaction_date: "2026-12-03", transaction_type: "EXPENSE" as const, amount: 50, category_id: "food" },
  ];
  it("totals income, expenses and net", () => {
    expect(summarize(tx.slice(0, 3))).toEqual({ incomeSatang: 100000, expenseSatang: 40010, netSatang: 59990, count: 3 });
  });
  it("breaks expenses down by category with percentages, including uncategorized", () => {
    const items = breakdownByCategory(tx.slice(0, 3), "EXPENSE", [cat("food", "EXPENSE", "Food")]);
    expect(items.map((i) => [i.name, i.totalSatang, i.percent])).toEqual([
      ["Food", 30010, 75],
      ["Uncategorized", 10000, 25],
    ]);
  });
  it("builds a 12-month trend for one year", () => {
    const trend = monthlyTrend(tx, 2026);
    expect(trend).toHaveLength(12);
    expect(trend[10]).toMatchObject({ incomeSatang: 100000, expenseSatang: 40010 });
    expect(trend[11].expenseSatang).toBe(5000);
    expect(monthlyTrend(tx, 2025).every((p) => p.incomeSatang === 0 && p.expenseSatang === 0)).toBe(true);
  });
});

describe("splitNewTransactions", () => {
  const mk = (id: string, date: string, amountSatang: number, balanceSatang: number) => ({
    id,
    date,
    time: "10:00",
    description: id,
    note: null,
    type: "EXPENSE" as const,
    amountSatang,
    balanceSatang,
    code: null,
    channel: null,
    page: 1,
  });
  const stored = (date: string, amount: string, balance: number) => ({
    transaction_date: date,
    transaction_time: "10:00:00",
    transaction_type: "EXPENSE",
    amount,
    balance,
  });

  it("keeps only rows that are not already stored", () => {
    const parsed = [mk("old", "2026-11-05", 10050, 89950), mk("new", "2026-12-02", 500, 100)];
    const { fresh, duplicates } = splitNewTransactions(parsed, [stored("2026-11-05", "100.50", 899.5)]);
    expect(duplicates.map((p) => p.id)).toEqual(["old"]);
    expect(fresh.map((p) => p.id)).toEqual(["new"]);
  });
  it("matches one-to-one so identical rows are not all swallowed by one stored row", () => {
    const parsed = [mk("a", "2026-11-05", 100, 5), mk("b", "2026-11-05", 100, 5)];
    const { fresh, duplicates } = splitNewTransactions(parsed, [stored("2026-11-05", "1.00", 0.05)]);
    expect(duplicates).toHaveLength(1);
    expect(fresh).toHaveLength(1);
  });
});
