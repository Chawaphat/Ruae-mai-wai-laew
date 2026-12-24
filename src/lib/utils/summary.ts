import type { Category, TransactionType } from "@/types";
import { numericToSatang } from "./money";
import { cycleMonthOf, pad2 } from "./date";

export interface SummaryTransaction {
  transaction_date: string;
  transaction_type: TransactionType;
  amount: number | string;
  category_id: string | null;
}

export interface MonthSummary {
  incomeSatang: number;
  expenseSatang: number;
  netSatang: number;
  count: number;
}

/** Totals use the statement's own INCOME/EXPENSE classification; nothing is reclassified automatically. */
export function summarize(transactions: SummaryTransaction[]): MonthSummary {
  let income = 0;
  let expense = 0;
  for (const t of transactions) {
    const amount = numericToSatang(t.amount);
    if (t.transaction_type === "INCOME") income += amount;
    else expense += amount;
  }
  return { incomeSatang: income, expenseSatang: expense, netSatang: income - expense, count: transactions.length };
}

export interface CategoryBreakdownItem {
  categoryId: string | null;
  name: string;
  color: string | null;
  totalSatang: number;
  count: number;
  /** 0-100, one decimal place */
  percent: number;
}

export const UNCATEGORIZED_LABEL = "Uncategorized";

export function breakdownByCategory(
  transactions: SummaryTransaction[],
  type: TransactionType,
  categories: Category[],
): CategoryBreakdownItem[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map<string | null, { total: number; count: number }>();
  let grand = 0;
  for (const t of transactions) {
    if (t.transaction_type !== type) continue;
    const amount = numericToSatang(t.amount);
    grand += amount;
    const entry = totals.get(t.category_id) ?? { total: 0, count: 0 };
    entry.total += amount;
    entry.count += 1;
    totals.set(t.category_id, entry);
  }
  return [...totals.entries()]
    .map(([categoryId, { total, count }]) => {
      const category = categoryId ? byId.get(categoryId) : undefined;
      return {
        categoryId,
        name: category?.name ?? UNCATEGORIZED_LABEL,
        color: category?.color ?? null,
        totalSatang: total,
        count,
        percent: grand === 0 ? 0 : Math.round((total / grand) * 1000) / 10,
      };
    })
    .sort((a, b) => b.totalSatang - a.totalSatang || a.name.localeCompare(b.name));
}

export interface MonthlyTrendPoint {
  month: number;
  label: string;
  incomeSatang: number;
  expenseSatang: number;
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Income and expenses for each month (1-12) of the given year. */
export function monthlyTrend(transactions: SummaryTransaction[], year: number, startDay = 1): MonthlyTrendPoint[] {
  const points: MonthlyTrendPoint[] = MONTH_LABELS.map((label, i) => ({
    month: i + 1,
    label,
    incomeSatang: 0,
    expenseSatang: 0,
  }));
  for (const t of transactions) {
    const { year: y, month: m } = cycleMonthOf(t.transaction_date, startDay);
    if (y !== year || m < 1 || m > 12) continue;
    const amount = numericToSatang(t.amount);
    if (t.transaction_type === "INCOME") points[m - 1].incomeSatang += amount;
    else points[m - 1].expenseSatang += amount;
  }
  return points;
}

export function monthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}
