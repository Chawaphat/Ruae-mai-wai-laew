import type { ParsedStatementTransaction } from "@/lib/pdf/parser-types";
import { numericToSatang } from "./money";

export interface ExistingTransactionKey {
  transaction_date: string;
  transaction_time: string | null;
  transaction_type: string;
  amount: number | string;
  balance: number | string | null;
}

function key(date: string, time: string | null, type: string, amountSatang: number, balanceSatang: number | null): string {
  return [date, time ? time.slice(0, 5) : "", type, amountSatang, balanceSatang ?? ""].join("|");
}

/**
 * Splits parsed rows into ones that are new and ones already stored (same date, time, type,
 * amount and balance). A re-downloaded or overlapping statement has different file bytes but
 * repeats rows already imported. Matching is one-to-one, so two genuinely identical rows are
 * only treated as duplicates if the database also holds two of them.
 */
export function splitNewTransactions(
  parsed: ParsedStatementTransaction[],
  existing: ExistingTransactionKey[],
): { fresh: ParsedStatementTransaction[]; duplicates: ParsedStatementTransaction[] } {
  const remaining = new Map<string, number>();
  for (const e of existing) {
    const k = key(
      e.transaction_date,
      e.transaction_time,
      e.transaction_type,
      numericToSatang(e.amount),
      e.balance === null ? null : numericToSatang(e.balance),
    );
    remaining.set(k, (remaining.get(k) ?? 0) + 1);
  }
  const fresh: ParsedStatementTransaction[] = [];
  const duplicates: ParsedStatementTransaction[] = [];
  for (const p of parsed) {
    const k = key(p.date, p.time, p.type, p.amountSatang, p.balanceSatang);
    const left = remaining.get(k) ?? 0;
    if (left > 0) {
      remaining.set(k, left - 1);
      duplicates.push(p);
    } else {
      fresh.push(p);
    }
  }
  return { fresh, duplicates };
}
