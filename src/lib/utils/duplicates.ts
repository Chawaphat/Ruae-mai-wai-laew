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
 * Finds parsed rows that already exist in the database (same date, time, type, amount and
 * balance). A re-downloaded statement PDF has different bytes (so a different file hash) but the
 * same rows; this catches that case so the user can be warned.
 */
export function findOverlappingTransactions(
  parsed: ParsedStatementTransaction[],
  existing: ExistingTransactionKey[],
): ParsedStatementTransaction[] {
  const seen = new Set(
    existing.map((e) =>
      key(
        e.transaction_date,
        e.transaction_time,
        e.transaction_type,
        numericToSatang(e.amount),
        e.balance === null ? null : numericToSatang(e.balance),
      ),
    ),
  );
  return parsed.filter((p) => seen.has(key(p.date, p.time, p.type, p.amountSatang, p.balanceSatang)));
}
