/** Split maths on integer satang, so shares always add up to the total exactly. */

/**
 * Splits a total equally. Any leftover satang are handed out one each to the first
 * participants (the owner is index 0), so shares differ by at most 0.01.
 */
export function equalSplit(totalSatang: number, participants: number): number[] {
  if (!Number.isInteger(totalSatang) || totalSatang < 0 || !Number.isInteger(participants) || participants < 1) return [];
  const base = Math.floor(totalSatang / participants);
  const remainder = totalSatang - base * participants;
  return Array.from({ length: participants }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** Returns an error message, or null when the custom shares are valid. */
export function validateShares(totalSatang: number, shares: Array<number | null>): string | null {
  if (shares.length < 2) return "Add at least one other participant.";
  if (shares.some((s) => s === null || !Number.isFinite(s))) return "Enter a valid amount for every participant.";
  if (shares.some((s) => (s as number) < 0)) return "Shares cannot be negative.";
  const sum = (shares as number[]).reduce((a, b) => a + b, 0);
  if (sum !== totalSatang) return "SUM_MISMATCH";
  return null;
}
