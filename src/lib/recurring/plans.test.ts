import { describe, expect, it } from "vitest";
import { commitmentFor, friendOutstandingSatang, friendProgress, installmentNumber, isDueIn, monthlyFromTotal, monthsAfter, paymentStatus, periodOf, type PlanTerms } from "./plans";

const plan = (over: Partial<PlanTerms> = {}): PlanTerms => ({ startDate: "2026-10-15", totalMonths: 6, monthlySatang: 100000, sharesSatang: 40000, isActive: true, ...over });

describe("recurring plans", () => {
  it("numbers instalments from the start month", () => {
    expect(installmentNumber("2026-10-15", 2026, 10)).toBe(1);
    expect(installmentNumber("2026-10-15", 2027, 3)).toBe(6);
    expect(installmentNumber("2026-10-15", 2026, 9)).toBe(0);
  });

  it("is due only within the term, and always for ongoing plans", () => {
    expect(isDueIn(plan(), 2026, 9)).toBe(false);
    expect(isDueIn(plan(), 2027, 3)).toBe(true);
    expect(isDueIn(plan(), 2027, 4)).toBe(false);
    expect(isDueIn(plan({ totalMonths: null }), 2030, 1)).toBe(true);
    expect(isDueIn(plan({ isActive: false }), 2026, 11)).toBe(false);
  });

  it("counts payments left after a month", () => {
    expect(monthsAfter(plan(), 2026, 12)).toBe(3);
    expect(monthsAfter(plan(), 2026, 1)).toBe(6);
    expect(monthsAfter(plan({ totalMonths: null }), 2026, 12)).toBeNull();
  });

  it("splits the monthly commitment between me and friends", () => {
    const c = commitmentFor([plan(), plan({ startDate: "2027-01-01" })], 2026, 11);
    expect(c).toEqual({ totalSatang: 100000, mineSatang: 60000, friendsSatang: 40000, count: 1 });
  });

  it("rounds a monthly payment up", () => {
    expect(monthlyFromTotal(100000, 3)).toBe(33334);
  });

  it("derives the payment status of a month from linked payments", () => {
    const now = { year: 2026, month: 11 };
    expect(paymentStatus(plan(), 2026, 11, 60000, now)).toBe("paid");
    expect(paymentStatus(plan(), 2026, 11, 20000, now)).toBe("partial");
    expect(paymentStatus(plan(), 2026, 10, 0, now)).toBe("overdue");
    expect(paymentStatus(plan(), 2026, 11, 0, now)).toBe("due");
    expect(paymentStatus(plan(), 2027, 1, 0, now)).toBe("upcoming");
    expect(paymentStatus(plan({ sharesSatang: 100000 }), 2026, 11, 100000, now)).toBe("paid");
    expect(periodOf(2026, 3)).toBe("2026-03-01");
  });

  it("tracks whether a friend repaid their part of a month", () => {
    const shares = [{ contactId: "a", monthlyShareSatang: 28000 }];
    const none = friendProgress(shares, ["t1"], []);
    expect(none[0].hasShared).toBe(false);
    expect(friendOutstandingSatang(none[0])).toBe(28000);
    const part = friendProgress(shares, ["t1"], [{ transactionId: "t1", contactId: "a", owedSatang: 28000, paidSatang: 10000 }]);
    expect(friendOutstandingSatang(part[0])).toBe(18000);
    const done = friendProgress(shares, ["t1"], [{ transactionId: "t1", contactId: "a", owedSatang: 28000, paidSatang: 28000 }]);
    expect(friendOutstandingSatang(done[0])).toBe(0);
    expect(friendProgress(shares, ["t2"], [{ transactionId: "t1", contactId: "a", owedSatang: 1, paidSatang: 0 }])[0].hasShared).toBe(false);
  });
});
