import { cycleMonthOf } from "@/lib/utils/date";
import { numericToSatang } from "@/lib/utils/money";
import type { SummaryTransaction } from "@/lib/utils/summary";
import type { TransactionType } from "@/types";

/** A row of the transaction_report view. */
export interface ReportRow {
  /** Transaction id (also set on a category slice's extra row). */
  id?: string;
  transaction_date: string;
  transaction_type: TransactionType;
  /** Full bank amount (for personal-category slices: the slice amount). */
  amount: number | string;
  category_id: string | null;
  /** Amount after removing pass-through/transfer slices and other people's shares. */
  personal_amount: number | string;
  reimbursed_amount: number | string;
  /** Amount after removing pass-through/transfer slices only (other people's shares stay). */
  gross_amount: number | string;
  /** True for an extra row carrying a personal slice with its own category. */
  is_allocation: boolean;
}

export type ReportView = "gross" | "net";

export interface SharedReport {
  /** Real personal income: excludes pass-through, transfers and repayments. */
  grossIncome: number;
  /** Personal expenses at full amounts (other people's shares included, pass-through and transfers excluded). */
  grossExpenses: number;
  /** Only your own share of every expense. */
  netPersonalExpenses: number;
  /** Repayments received in the period (by repayment date). */
  reimbursements: number;
  /** Gross income + reimbursements − gross expenses. */
  netCashFlow: number;
  /** Gross expenses − reimbursements. */
  netCashOutflow: number;
}

export function buildReport(rows: ReportRow[], reimbursementsSatang: number): SharedReport {
  let grossIncome = 0;
  let grossExpenses = 0;
  let personal = 0;
  for (const r of rows) {
    const amount = numericToSatang(r.gross_amount);
    if (r.transaction_type === "INCOME") {
      grossIncome += amount - numericToSatang(r.reimbursed_amount);
    } else {
      grossExpenses += amount;
      personal += numericToSatang(r.personal_amount);
    }
  }
  return {
    grossIncome,
    grossExpenses,
    netPersonalExpenses: personal,
    reimbursements: reimbursementsSatang,
    netCashFlow: grossIncome + reimbursementsSatang - grossExpenses,
    netCashOutflow: grossExpenses - reimbursementsSatang,
  };
}

/**
 * Rows for the category charts. "gross" charts full expense amounts, "net" only your share.
 * Income never includes the part that is a repayment.
 */
export function toChartRows(rows: ReportRow[], view: ReportView): SummaryTransaction[] {
  const out: SummaryTransaction[] = [];
  for (const r of rows) {
    const satang =
      r.transaction_type === "INCOME"
        ? numericToSatang(r.gross_amount) - numericToSatang(r.reimbursed_amount)
        : numericToSatang(view === "net" ? r.personal_amount : r.gross_amount);
    if (satang <= 0) continue;
    out.push({
      transaction_date: r.transaction_date,
      transaction_type: r.transaction_type,
      amount: satang / 100,
      category_id: r.category_id,
    });
  }
  return out;
}

/** Repayments grouped by calendar month (1-12) of the repayment date, for the given year. */
export function reimbursementsByMonth(settlements: Array<{ amount: number | string; settled_on: string }>, year: number, startDay = 1): number[] {
  const months = Array<number>(12).fill(0);
  for (const s of settlements) {
    const { year: y, month: m } = cycleMonthOf(s.settled_on, startDay);
    if (y === year && m >= 1 && m <= 12) months[m - 1] += numericToSatang(s.amount);
  }
  return months;
}
