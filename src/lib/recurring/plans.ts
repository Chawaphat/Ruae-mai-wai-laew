/** Pure schedule maths for recurring payment plans (amounts in satang). */
export interface PlanTerms {
  startDate: string;
  totalMonths: number | null;
  monthlySatang: number;
  sharesSatang: number;
  isActive: boolean;
}

/** 1-based number of the payment due in the given month (<= 0 before the plan starts). */
export function installmentNumber(startDate: string, year: number, month: number): number {
  const [y, m] = startDate.split("-").map(Number);
  return (year - y) * 12 + (month - m) + 1;
}

export function isDueIn(plan: PlanTerms, year: number, month: number): boolean {
  if (!plan.isActive) return false;
  const n = installmentNumber(plan.startDate, year, month);
  return n >= 1 && (plan.totalMonths === null || n <= plan.totalMonths);
}

/** Payments still to come after the given month; null for ongoing plans. */
export function monthsAfter(plan: PlanTerms, year: number, month: number): number | null {
  if (plan.totalMonths === null) return null;
  return Math.max(0, plan.totalMonths - Math.max(installmentNumber(plan.startDate, year, month), 0));
}

export function myShareSatang(plan: PlanTerms): number {
  return Math.max(0, plan.monthlySatang - plan.sharesSatang);
}

export interface MonthlyCommitment {
  totalSatang: number;
  mineSatang: number;
  friendsSatang: number;
  count: number;
}

export function commitmentFor(plans: PlanTerms[], year: number, month: number): MonthlyCommitment {
  const out: MonthlyCommitment = { totalSatang: 0, mineSatang: 0, friendsSatang: 0, count: 0 };
  for (const p of plans) {
    if (!isDueIn(p, year, month)) continue;
    out.count += 1;
    out.totalSatang += p.monthlySatang;
    out.mineSatang += myShareSatang(p);
    out.friendsSatang += Math.min(p.sharesSatang, p.monthlySatang);
  }
  return out;
}

/** Monthly payment for a fixed-term plan: the total split over the months, rounded up to the satang. */
export function monthlyFromTotal(totalSatang: number, months: number): number {
  return Math.ceil(totalSatang / months);
}

export type PaymentStatus = "paid" | "partial" | "overdue" | "due" | "upcoming";

/** Amount the user has to pay for one month: their own share, or the whole amount when friends cover it all. */
export function dueSatang(plan: PlanTerms): number {
  const mine = myShareSatang(plan);
  return mine > 0 ? mine : plan.monthlySatang;
}

export function paymentStatus(plan: PlanTerms, year: number, month: number, paidSatang: number, today: { year: number; month: number }): PaymentStatus {
  const due = dueSatang(plan);
  if (paidSatang >= due) return "paid";
  const diff = (year - today.year) * 12 + (month - today.month);
  if (paidSatang > 0) return "partial";
  if (diff < 0) return "overdue";
  return diff === 0 ? "due" : "upcoming";
}

/** First day of the month as stored in recurring_plan_payments.period. */
export function periodOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

export interface FriendShareProgress {
  contactId: string;
  expectedSatang: number;
  owedSatang: number;
  paidSatang: number;
  /** True once a shared expense exists for a linked payment of this month. */
  hasShared: boolean;
}

/** Whether each friend of a plan has repaid their part of one month's linked payments. */
export function friendProgress(
  shares: { contactId: string; monthlyShareSatang: number }[],
  paymentTransactionIds: string[],
  friendSplits: { transactionId: string; contactId: string; owedSatang: number; paidSatang: number }[],
): FriendShareProgress[] {
  const txs = new Set(paymentTransactionIds);
  return shares.map((s) => {
    const mine = friendSplits.filter((f) => f.contactId === s.contactId && txs.has(f.transactionId));
    return {
      contactId: s.contactId,
      expectedSatang: s.monthlyShareSatang,
      owedSatang: mine.reduce((a, f) => a + f.owedSatang, 0),
      paidSatang: mine.reduce((a, f) => a + f.paidSatang, 0),
      hasShared: mine.length > 0,
    };
  });
}

/** What a friend still has to hand over: the unpaid part of their shared expense, or their whole share if none exists yet. */
export function friendOutstandingSatang(p: FriendShareProgress): number {
  return p.hasShared ? Math.max(0, p.owedSatang - p.paidSatang) : p.expectedSatang;
}
