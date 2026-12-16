import { describe, expect, it } from "vitest";
import { buildReport, reimbursementsByMonth, toChartRows, type ReportRow } from "./report";

const row = (o: Partial<ReportRow>): ReportRow => ({
  transaction_date: "2026-01-10",
  transaction_type: "EXPENSE",
  amount: 0,
  category_id: null,
  personal_amount: 0,
  reimbursed_amount: 0,
  gross_amount: o.amount ?? 0,
  is_allocation: false,
  ...o,
});

// 300 trip split 100 / 120 / 80, 100 of it repaid via a 100 income transfer, plus 50 salary-like income.
const rows: ReportRow[] = [
  row({ amount: 300, personal_amount: 100, category_id: "travel" }),
  row({ amount: 50, personal_amount: 50, category_id: "food" }),
  row({ transaction_type: "INCOME", amount: 100, reimbursed_amount: 100 }),
  row({ transaction_type: "INCOME", amount: 50, category_id: "salary" }),
];

describe("buildReport", () => {
  const r = buildReport(rows, 10000);
  it("gross expenses are the full amounts", () => expect(r.grossExpenses).toBe(35000));
  it("personal expenses only count your share", () => expect(r.netPersonalExpenses).toBe(15000));
  it("repayments are not income", () => expect(r.grossIncome).toBe(5000));
  it("net cash flow adds reimbursements", () => expect(r.netCashFlow).toBe(5000 + 10000 - 35000));
  it("net cash outflow subtracts reimbursements", () => expect(r.netCashOutflow).toBe(25000));
  it("is all zero without data", () => expect(buildReport([], 0).netCashFlow).toBe(0));
  it("personal expense does not depend on repayments", () => {
    expect(buildReport(rows, 0).netPersonalExpenses).toBe(r.netPersonalExpenses);
  });
});

describe("toChartRows", () => {
  it("net view uses personal share", () => {
    const e = toChartRows(rows, "net").filter((x) => x.transaction_type === "EXPENSE");
    expect(e.map((x) => x.amount)).toEqual([100, 50]);
  });
  it("gross view uses full amounts", () => {
    const e = toChartRows(rows, "gross").filter((x) => x.transaction_type === "EXPENSE");
    expect(e.map((x) => x.amount)).toEqual([300, 50]);
  });
  it("drops fully reimbursed income", () => {
    const i = toChartRows(rows, "gross").filter((x) => x.transaction_type === "INCOME");
    expect(i).toHaveLength(1);
    expect(i[0].category_id).toBe("salary");
  });
});

describe("reimbursementsByMonth", () => {
  it("attributes to the repayment month, not the expense month", () => {
    const m = reimbursementsByMonth(
      [{ amount: 20, settled_on: "2026-02-01" }, { amount: 30, settled_on: "2026-02-15" }, { amount: 5, settled_on: "2025-12-31" }],
      2026,
    );
    expect(m[1]).toBe(5000);
    expect(m[0]).toBe(0);
    expect(m.reduce((a, b) => a + b, 0)).toBe(5000);
  });
});
