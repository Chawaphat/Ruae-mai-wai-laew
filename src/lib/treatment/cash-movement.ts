import { numericToSatang } from "@/lib/utils/money";
import type { ReportRow } from "@/lib/shared/report";

export interface AllocationReportRow {
  transaction_type: "INCOME" | "EXPENSE" | string;
  treatment_kind: "PASS_THROUGH" | "TRANSFER" | string;
  amount: number | string;
}

export interface CashMovement {
  /** Every incoming / outgoing bank transaction, at its full original amount. */
  moneyIn: number;
  moneyOut: number;
  passThroughIn: number;
  passThroughOut: number;
  /** Own-account transfers; both sides of a linked pair are counted. */
  transferIn: number;
  transferOut: number;
  /** Money in and out that is part of personal income/expenses. */
  personalIn: number;
  personalOut: number;
}

/**
 * Cash movement is built from the original transaction amounts, so linking or splitting a
 * transaction never changes the totals; treatment slices only change how they are described.
 */
export function buildCashMovement(rows: ReportRow[], allocations: AllocationReportRow[]): CashMovement {
  const m: CashMovement = {
    moneyIn: 0,
    moneyOut: 0,
    passThroughIn: 0,
    passThroughOut: 0,
    transferIn: 0,
    transferOut: 0,
    personalIn: 0,
    personalOut: 0,
  };
  for (const r of rows) {
    // Personal slices are extra rows of a transaction already counted in full.
    if (r.is_allocation) continue;
    const amount = numericToSatang(r.amount);
    if (r.transaction_type === "INCOME") m.moneyIn += amount;
    else m.moneyOut += amount;
  }
  for (const a of allocations) {
    const amount = numericToSatang(a.amount);
    const incoming = a.transaction_type === "INCOME";
    if (a.treatment_kind === "TRANSFER") {
      if (incoming) m.transferIn += amount;
      else m.transferOut += amount;
    } else if (incoming) m.passThroughIn += amount;
    else m.passThroughOut += amount;
  }
  m.personalIn = m.moneyIn - m.passThroughIn - m.transferIn;
  m.personalOut = m.moneyOut - m.passThroughOut - m.transferOut;
  return m;
}
