import { describe, expect, it } from "vitest";
import { buildCashMovement } from "./cash-movement";
import { buildReport, toChartRows, type ReportRow } from "@/lib/shared/report";

const row = (o: Partial<ReportRow>): ReportRow => ({
  transaction_date: "2026-03-10",
  transaction_type: "EXPENSE",
  amount: 0,
  category_id: null,
  personal_amount: 0,
  reimbursed_amount: 0,
  gross_amount: o.amount ?? 0,
  is_allocation: false,
  ...o,
});

// Tuition: +20000 from mother and -20000 to the university (both fully pass-through).
const tuition = [
  row({ transaction_type: "INCOME", amount: 20000, gross_amount: 0, personal_amount: 0 }),
  row({ amount: 20000, gross_amount: 0, personal_amount: 0 }),
];
// A 1000 purchase: 600 for a friend (pass-through), 400 personal in "food" (extra row).
const split = [
  row({ amount: 1000, gross_amount: 0, personal_amount: 0, category_id: "shopping" }),
  row({ amount: 400, gross_amount: 400, personal_amount: 400, category_id: "food", is_allocation: true }),
];
// 100 received: 60 pass-through, 40 re-classified as personal Gift income.
const excess = [
  row({ transaction_type: "INCOME", amount: 100, gross_amount: 0, personal_amount: 0 }),
  row({ transaction_type: "INCOME", amount: 40, gross_amount: 40, personal_amount: 40, category_id: "gift", is_allocation: true }),
];
const plain = row({ amount: 10, personal_amount: 10, category_id: "food" });

describe("dashboard with treatments", () => {
  it("pass-through money is not personal income or expense", () => {
    const r = buildReport(tuition, 0);
    expect(r.grossIncome).toBe(0);
    expect(r.grossExpenses).toBe(0);
    expect(r.netPersonalExpenses).toBe(0);
    expect(r.netCashFlow).toBe(0);
  });
  it("only the personal portion of a split transaction is an expense", () => {
    const r = buildReport([...split, plain], 0);
    expect(r.grossExpenses).toBe(41000);
    expect(r.netPersonalExpenses).toBe(41000);
  });
  it("re-classified excess becomes personal income in its own category", () => {
    const income = toChartRows(excess, "net").filter((x) => x.transaction_type === "INCOME");
    expect(income).toEqual([expect.objectContaining({ amount: 40, category_id: "gift" })]);
    expect(buildReport(excess, 0).grossIncome).toBe(4000);
  });
  it("category chart only contains the personal slice", () => {
    for (const view of ["net", "gross"] as const) {
      const out = toChartRows([...split, plain], view);
      expect(out.map((x) => [x.category_id, x.amount])).toEqual([["food", 400], ["food", 10]]);
    }
  });
  it("shared-expense repayments are still excluded from income", () => {
    const linked = row({ transaction_type: "INCOME", amount: 100, gross_amount: 100, reimbursed_amount: 100 });
    expect(buildReport([linked], 10000).grossIncome).toBe(0);
  });
});

describe("buildCashMovement", () => {
  it("counts full bank amounts once, whatever the allocations", () => {
    const m = buildCashMovement([...tuition, ...split, ...excess, plain], [
      { transaction_type: "INCOME", treatment_kind: "PASS_THROUGH", amount: 20000 },
      { transaction_type: "EXPENSE", treatment_kind: "PASS_THROUGH", amount: 20000 },
      { transaction_type: "EXPENSE", treatment_kind: "PASS_THROUGH", amount: 600 },
      { transaction_type: "INCOME", treatment_kind: "PASS_THROUGH", amount: 60 },
    ]);
    expect(m.moneyIn).toBe((20000 + 100) * 100);
    expect(m.moneyOut).toBe((20000 + 1000 + 10) * 100);
    expect(m.passThroughIn).toBe(2006000);
    expect(m.passThroughOut).toBe(2060000);
    expect(m.personalIn).toBe(m.moneyIn - m.passThroughIn);
    expect(m.personalOut).toBe(41000);
  });
  it("reports own-account transfers separately", () => {
    const m = buildCashMovement(
      [row({ amount: 300 }), row({ transaction_type: "INCOME", amount: 300 })],
      [
        { transaction_type: "EXPENSE", treatment_kind: "TRANSFER", amount: "300.00" },
        { transaction_type: "INCOME", treatment_kind: "TRANSFER", amount: "300.00" },
      ],
    );
    expect([m.transferIn, m.transferOut, m.passThroughIn, m.personalIn, m.personalOut]).toEqual([30000, 30000, 0, 0, 0]);
  });
  it("is zero without data", () => {
    expect(buildCashMovement([], []).moneyIn).toBe(0);
  });
});
