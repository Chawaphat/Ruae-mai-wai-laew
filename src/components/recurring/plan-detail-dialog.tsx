"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Alert, Button, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listPlanPayments, transactionsByIds, unlinkPlanPayment, type PaymentTransaction, type PlanPayment, type RecurringPlan } from "@/lib/db/recurring";
import { friendSplitsFor, listContacts, type Contact, type FriendSplit } from "@/lib/db/shared";
import { dueSatang, friendOutstandingSatang, friendProgress, installmentNumber, paymentStatus, periodOf } from "@/lib/recurring/plans";
import { formatDate, formatMonth } from "@/lib/utils/date";
import { formatSatang } from "@/lib/utils/money";
import { planTerms } from "./monthly-commitments-card";
import { StatusBadge } from "./status-badge";

function monthsToShow(plan: RecurringPlan, today: { year: number; month: number }): { year: number; month: number }[] {
  const [sy, sm] = plan.startDate.split("-").map(Number);
  const startIdx = sy * 12 + (sm - 1);
  const nowIdx = today.year * 12 + (today.month - 1);
  const endIdx = plan.totalMonths === null ? nowIdx + 1 : startIdx + plan.totalMonths - 1;
  const from = plan.totalMonths === null ? Math.max(startIdx, nowIdx - 11) : startIdx;
  const out: { year: number; month: number }[] = [];
  for (let i = from; i <= endIdx; i++) out.push({ year: Math.floor(i / 12), month: (i % 12) + 1 });
  return out;
}

/** Month-by-month status of one plan and the transactions linked to each month. */
export function PlanDetailDialog({ plan, onClose, onChanged }: { plan: RecurringPlan; onClose: () => void; onChanged: () => void }) {
  const [payments, setPayments] = useState<PlanPayment[] | null>(null);
  const [txs, setTxs] = useState<Map<string, PaymentTransaction>>(new Map());
  const [friends, setFriends] = useState<FriendSplit[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [error, setError] = useState<string | null>(null);
  const today = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }, []);
  const terms = planTerms(plan);

  async function load() {
    try {
      const supabase = getSupabaseBrowserClient();
      const p = await listPlanPayments(supabase, { planId: plan.id });
      const ids = [...new Set(p.map((x) => x.transactionId))];
      const [t, f, c] = await Promise.all([transactionsByIds(supabase, ids), friendSplitsFor(supabase, ids), listContacts(supabase)]);
      setTxs(t);
      setFriends(f);
      setContacts(c);
      setPayments(p);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load payments.");
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.id]);

  async function unlink(id: string) {
    try {
      await unlinkPlanPayment(getSupabaseBrowserClient(), id);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the link.");
    }
  }

  const months = monthsToShow(plan, today);
  const paidTotal = (payments ?? []).reduce((a, p) => a + p.amountSatang, 0);
  const paidMonths = months.filter((m) => {
    const sum = (payments ?? []).filter((p) => p.period === periodOf(m.year, m.month)).reduce((a, p) => a + p.amountSatang, 0);
    return paymentStatus(terms, m.year, m.month, sum, today) === "paid";
  }).length;

  return (
    <Dialog title={plan.name} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!payments ? (
          <Spinner />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <div className="text-xs text-muted">Per month (your share)</div>
                <div className="font-medium">{formatSatang(dueSatang(terms))}</div>
              </div>
              <div>
                <div className="text-xs text-muted">{plan.totalMonths === null ? "Months paid" : "Paid months"}</div>
                <div className="font-medium">{plan.totalMonths === null ? paidMonths : `${paidMonths} of ${plan.totalMonths}`}</div>
              </div>
              <div>
                <div className="text-xs text-muted">Linked payments total</div>
                <div className="font-medium">{formatSatang(paidTotal)}</div>
              </div>
            </div>
            <p className="text-xs text-muted">
              Link a payment from the Transactions page: choose the Installments category (or split) and pick this plan. A month counts as paid once your share is covered.
            </p>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {months.map((m) => {
                const period = periodOf(m.year, m.month);
                const list = payments.filter((p) => p.period === period);
                const sum = list.reduce((a, p) => a + p.amountSatang, 0);
                const status = paymentStatus(terms, m.year, m.month, sum, today);
                const n = installmentNumber(plan.startDate, m.year, m.month);
                return (
                  <li key={period} className="space-y-1 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {plan.totalMonths !== null ? `#${n} · ` : ""}
                        {formatMonth(m.year, m.month)}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs text-muted">
                          {formatSatang(sum)} / {formatSatang(dueSatang(terms))}
                        </span>
                        <StatusBadge status={status} />
                      </span>
                    </div>
                    {plan.shares.length > 0 && list.length > 0
                      ? friendProgress(plan.shares, list.map((p) => p.transactionId), friends).map((f) => {
                          const out = friendOutstandingSatang(f);
                          return (
                            <div key={f.contactId} className="flex items-center justify-between gap-2 pl-3 text-xs">
                              <span>{contacts.find((c) => c.id === f.contactId)?.name ?? "Friend"}</span>
                              <span className={out > 0 ? "text-danger" : "text-primary"}>
                                {f.hasShared ? `${formatSatang(f.paidSatang)} / ${formatSatang(f.owedSatang)}` : `${formatSatang(f.expectedSatang)} · no shared expense yet`}
                                {out === 0 ? " ✓ paid" : ` · owes ${formatSatang(out)}`}
                              </span>
                            </div>
                          );
                        })
                      : null}
                    {list.map((p) => {
                      const t = txs.get(p.transactionId);
                      return (
                        <div key={p.id} className="flex items-center justify-between gap-2 pl-3 text-xs text-muted">
                          <span>
                            {t ? `${formatDate(t.date)} · ${t.description}` : "Transaction"} · {formatSatang(p.amountSatang)}
                          </span>
                          <Button variant="ghost" aria-label="Remove link" onClick={() => void unlink(p.id)}>
                            <X className="size-3.5" aria-hidden />
                          </Button>
                        </div>
                      );
                    })}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
