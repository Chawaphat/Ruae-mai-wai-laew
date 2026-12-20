"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listPlanPayments, listRecurringPlans, type PlanPayment, type RecurringPlan } from "@/lib/db/recurring";
import { friendSplitsFor, type FriendSplit } from "@/lib/db/shared";
import { commitmentFor, dueSatang, friendOutstandingSatang, friendProgress, isDueIn, paymentStatus, periodOf, type PlanTerms } from "@/lib/recurring/plans";
import { StatusBadge } from "./status-badge";
import { formatMonth } from "@/lib/utils/date";
import { formatSatang } from "@/lib/utils/money";

export function planTerms(p: RecurringPlan): PlanTerms {
  return {
    startDate: p.startDate,
    totalMonths: p.totalMonths,
    monthlySatang: p.monthlySatang,
    sharesSatang: p.shares.reduce((a, s) => a + s.monthlyShareSatang, 0),
    isActive: p.isActive,
  };
}

function addMonths(year: number, month: number, n: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + n;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

/** Planned monthly payments versus the transactions linked to each plan for the selected month. */
export function MonthlyCommitmentsCard({ year, month }: { year: number; month: number }) {
  const [plans, setPlans] = useState<RecurringPlan[] | null>(null);
  const [payments, setPayments] = useState<PlanPayment[]>([]);
  const [friends, setFriends] = useState<FriendSplit[]>([]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    Promise.all([listRecurringPlans(supabase), listPlanPayments(supabase, { fromPeriod: periodOf(year, month), toPeriod: periodOf(year, month) })]).then(
      async ([p, pay]) => {
        const f = await friendSplitsFor(supabase, [...new Set(pay.map((x) => x.transactionId))]);
        setPlans(p);
        setPayments(pay);
        setFriends(f);
      },
      () => setPlans([]),
    );
  }, [year, month]);

  const terms = useMemo(() => (plans ?? []).map(planTerms), [plans]);
  const planned = useMemo(() => commitmentFor(terms, year, month), [terms, year, month]);
  const today = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }, []);
  const due = useMemo(
    () =>
      (plans ?? [])
        .filter((p) => isDueIn(planTerms(p), year, month))
        .map((p) => {
          const t = planTerms(p);
          const paid = payments.filter((x) => x.planId === p.id).reduce((a, x) => a + x.amountSatang, 0);
          const mine = payments.filter((x) => x.planId === p.id);
          const friendsOwe = friendProgress(p.shares, mine.map((x) => x.transactionId), friends).reduce((a, f) => a + friendOutstandingSatang(f), 0);
          return { plan: p, due: dueSatang(t), paid, status: paymentStatus(t, year, month, paid, today), friendsOwe, hasFriends: p.shares.length > 0 };
        }),
    [plans, payments, friends, year, month, today],
  );
  const paidTotal = due.reduce((a, d) => a + Math.min(d.paid, d.due), 0);
  const friendsOwe = due.reduce((a, d) => a + d.friendsOwe, 0);
  const left = due.reduce((a, d) => a + Math.max(0, d.due - d.paid), 0);
  const outlook = useMemo(
    () => Array.from({ length: 6 }, (_, i) => addMonths(year, month, i + 1)).map((m) => ({ ...m, ...commitmentFor(terms, m.year, m.month) })),
    [terms, year, month],
  );

  if (!plans) return null;
  return (
    <Card>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-medium">Monthly commitments</h2>
        <Link href="/recurring" className="text-sm text-primary hover:underline">
          Manage plans
        </Link>
      </div>
      <p className="mb-3 text-xs text-muted">Instalments and monthly bills due this month, and what you have already paid (transactions linked to each plan).</p>
      <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
        <div>
          <div className="text-xs text-muted">Must pay (your share)</div>
          <div className="font-medium">{formatSatang(planned.mineSatang)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Paid so far</div>
          <div className="font-medium">{formatSatang(paidTotal)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Still to pay</div>
          <div className={left > 0 ? "font-medium text-danger" : "font-medium"}>{formatSatang(left)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Friends still owe you</div>
          <div className={friendsOwe > 0 ? "font-medium text-danger" : "font-medium"}>{formatSatang(friendsOwe)}</div>
        </div>
      </div>
      {due.length === 0 ? (
        <p className="mt-3 text-xs text-muted">No plans are due in {formatMonth(year, month)}.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-lg border border-border text-sm">
          {due.map((d) => (
            <li key={d.plan.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span>{d.plan.name}</span>
              <span className="flex items-center gap-2">
                <span className="text-xs text-muted">
                  {formatSatang(d.paid)} / {formatSatang(d.due)}
                </span>
                <StatusBadge status={d.status} />
                {d.hasFriends ? (
                  <span className={d.friendsOwe > 0 ? "text-xs text-danger" : "text-xs text-primary"}>{d.friendsOwe > 0 ? `friends owe ${formatSatang(d.friendsOwe)}` : "friends paid ✓"}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>Next months (your share):</span>
        {outlook.map((m) => (
          <span key={`${m.year}-${m.month}`}>
            {formatMonth(m.year, m.month)} <strong className="text-foreground">{formatSatang(m.mineSatang)}</strong>
          </span>
        ))}
      </div>
    </Card>
  );
}
