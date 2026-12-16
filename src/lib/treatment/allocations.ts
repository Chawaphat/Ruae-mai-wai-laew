import { satangToDecimalString } from "@/lib/utils/money";

/** One slice of a bank transaction while it is being edited. */
export interface DraftAllocation {
  /** Set => belongs to a treatment. Null => an explicitly personal slice. */
  treatmentId: string | null;
  /** Only for personal slices. */
  categoryId: string | null;
  amountSatang: number;
}

export type AllocationProblem = "NON_POSITIVE" | "DUPLICATE" | "OVER_AVAILABLE";

export function draftTotal(drafts: DraftAllocation[]): number {
  return drafts.reduce((a, d) => a + d.amountSatang, 0);
}

/**
 * Money of the transaction still free after the drafts.
 * `committedElsewhereSatang` is what Shared Expenses (other people's shares / repayments) and
 * cancelled-treatment-free allocations outside this editor already use.
 */
export function remainingSatang(transactionSatang: number, committedElsewhereSatang: number, drafts: DraftAllocation[]): number {
  return transactionSatang - committedElsewhereSatang - draftTotal(drafts);
}

export function validateDrafts(
  transactionSatang: number,
  committedElsewhereSatang: number,
  drafts: DraftAllocation[],
): AllocationProblem | null {
  if (drafts.some((d) => !Number.isInteger(d.amountSatang) || d.amountSatang <= 0)) return "NON_POSITIVE";
  const keys = drafts.map((d) => (d.treatmentId ? `t:${d.treatmentId}` : `p:${d.categoryId ?? ""}`));
  if (new Set(keys).size !== keys.length) return "DUPLICATE";
  if (remainingSatang(transactionSatang, committedElsewhereSatang, drafts) < 0) return "OVER_AVAILABLE";
  return null;
}

export const PROBLEM_MESSAGES: Record<AllocationProblem, string> = {
  NON_POSITIVE: "Every amount must be greater than zero.",
  DUPLICATE: "Each treatment (or category) can only appear once for a transaction.",
  OVER_AVAILABLE: "The amounts add up to more than the transaction has available.",
};

/** Payload for the set_transaction_allocations RPC. */
export function toRpcPayload(drafts: DraftAllocation[]) {
  return drafts.map((d) => ({
    treatment_id: d.treatmentId,
    category_id: d.treatmentId ? null : d.categoryId,
    amount: Number(satangToDecimalString(d.amountSatang)),
  }));
}
