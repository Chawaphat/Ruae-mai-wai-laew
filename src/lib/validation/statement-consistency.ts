import type { ParsedStatement } from "@/lib/pdf/parser-types";

export interface ConsistencyCheck {
  label: string;
  ok: boolean;
  detail?: string;
}

export interface ConsistencyReport {
  /** verified: every check ran and passed. mismatch: at least one failed. unverifiable: not enough data to check. */
  status: "verified" | "mismatch" | "unverifiable";
  closingBalanceSatang: number | null;
  checks: ConsistencyCheck[];
  /** Transaction ids whose running balance did not match. */
  mismatchedIds: string[];
}

/**
 * Verifies the parsed rows against the statement's own numbers:
 *  - running balance (opening +/- each row = printed balance)
 *  - each page's brought-forward balance equals the previous page's last balance
 *  - printed debit/credit totals and item counts
 * Nothing is guessed: when required values are missing the report says "unverifiable".
 */
export function validateStatementConsistency(statement: ParsedStatement): ConsistencyReport {
  const checks: ConsistencyCheck[] = [];
  const mismatchedIds: string[] = [];
  const { transactions, openingBalanceSatang, totals } = statement;
  const last = transactions[transactions.length - 1];
  const closing = last?.balanceSatang ?? null;

  const canCheckRunning =
    openingBalanceSatang !== null && transactions.length > 0 && transactions.every((t) => t.balanceSatang !== null);

  if (!canCheckRunning) {
    checks.push({
      label: "Running balance",
      ok: false,
      detail: "Opening balance or a row balance is missing, so the balance chain cannot be verified.",
    });
  } else {
    let running = openingBalanceSatang;
    for (const t of transactions) {
      running += t.type === "INCOME" ? t.amountSatang : -t.amountSatang;
      if (running !== t.balanceSatang) {
        mismatchedIds.push(t.id);
        running = t.balanceSatang as number; // resync so one bad row does not flag every later row
      }
    }
    checks.push({
      label: "Running balance",
      ok: mismatchedIds.length === 0,
      detail: mismatchedIds.length === 0 ? undefined : `${mismatchedIds.length} row(s) do not match the printed balance.`,
    });
  }

  // Page continuity: brought-forward on page N must equal the last balance on the previous page.
  if (statement.broughtForward.length > 1) {
    let continuityOk = true;
    for (const bf of statement.broughtForward.slice(1)) {
      const before = [...transactions].reverse().find((t) => t.page < bf.page);
      if (!before || before.balanceSatang !== bf.balanceSatang) continuityOk = false;
    }
    checks.push({ label: "Page-to-page balance continuity", ok: continuityOk });
  }

  if (totals) {
    const sum = (type: "INCOME" | "EXPENSE") => transactions.filter((t) => t.type === type).reduce((s, t) => s + t.amountSatang, 0);
    const count = (type: "INCOME" | "EXPENSE") => transactions.filter((t) => t.type === type).length;
    if (totals.debitSatang !== null) {
      const actual = sum("EXPENSE");
      checks.push({ label: "Total debit amount", ok: actual === totals.debitSatang, detail: `parsed ${actual / 100}, statement ${totals.debitSatang / 100}` });
    }
    if (totals.creditSatang !== null) {
      const actual = sum("INCOME");
      checks.push({ label: "Total credit amount", ok: actual === totals.creditSatang, detail: `parsed ${actual / 100}, statement ${totals.creditSatang / 100}` });
    }
    if (totals.debitCount !== null) {
      const actual = count("EXPENSE");
      checks.push({ label: "Debit item count", ok: actual === totals.debitCount, detail: `parsed ${actual}, statement ${totals.debitCount}` });
    }
    if (totals.creditCount !== null) {
      const actual = count("INCOME");
      checks.push({ label: "Credit item count", ok: actual === totals.creditCount, detail: `parsed ${actual}, statement ${totals.creditCount}` });
    }
  }

  const failedOtherChecks = checks.some((c) => !c.ok && c.label !== "Running balance");
  const status: ConsistencyReport["status"] =
    failedOtherChecks || mismatchedIds.length > 0 ? "mismatch" : canCheckRunning ? "verified" : "unverifiable";

  return { status, closingBalanceSatang: closing, checks, mismatchedIds };
}
