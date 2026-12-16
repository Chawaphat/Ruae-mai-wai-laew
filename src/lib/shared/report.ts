import { numericToSatang } from "@/lib/utils/money";
import type { SummaryTransaction } from "@/lib/utils/summary";
import type { TransactionType } from "@/types";

/** A row of the transaction_report view. */
export interface ReportRow {
  transaction_date: string;
  transaction_type: TransactionType;
  amount: number | string;
  category_id: string | null;
  personal_amount: number | string;
  reimbursed_amount: number | string;
}

export type ReportView = "gross" | "net";

export interface SharedReport {
  /** Real income: incoming money minus the part that is a repayment. */
  grossIncome: number;
  /** Full amounts paid out, including other people's shares. */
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
    const amount = numericToSatang(r.amount);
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
        ? numericToSatang(r.amount) - numericToSatang(r.reimbursed_amount)
        : numericToSatang(view === "net" ? r.personal_amount : r.amount);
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
export function reimbursementsByMonth(settlements: Array<{ amount: number | string; settled_on: string }>, year: number): number[] {
  const months = Array<number>(12).fill(0);
  for (const s of settlements) {
    const [y, m] = s.settled_on.split("-").map(Number);
    if (y === year && m >= 1 && m <= 12) months[m - 1] += numericToSatang(s.amount);
  }
  return months;
}
