export interface BalanceRow {
  transaction_type: string;
  amountSatang: number;
  balanceSatang: number;
}

const signed = (r: BalanceRow) => (r.transaction_type === "INCOME" ? r.amountSatang : -r.amountSatang);

/**
 * Statement rows share one minute-level timestamp, so their order is unknown. Rows that were
 * posted in the same minute form a chain (each balance = previous balance + its own amount);
 * these helpers recover its two ends.
 */
export function closingBalance(group: BalanceRow[]): number | null {
  if (group.length === 0) return null;
  const last = group.find((c) => !group.some((o) => o !== c && o.balanceSatang === c.balanceSatang + signed(o))) ?? group[group.length - 1];
  return last.balanceSatang;
}

/** Balance before the first row of the group. */
export function openingBalance(group: BalanceRow[]): number | null {
  if (group.length === 0) return null;
  const first = group.find((f) => !group.some((o) => o !== f && f.balanceSatang === o.balanceSatang + signed(f))) ?? group[0];
  return first.balanceSatang - signed(first);
}
