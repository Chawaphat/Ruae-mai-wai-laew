"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Alert, Button, Field, Input, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { linkPlanPayment, listPlanPayments, listRecurringPlans, unlinkPlanPayment, type PlanPayment, type RecurringPlan } from "@/lib/db/recurring";
import { SplitDialog } from "@/components/shared/split-dialog";
import { listContacts, sharedExpenseIdsFor, type Contact } from "@/lib/db/shared";
import { categorySlicesFor } from "@/lib/db/treatments";
import { periodOf } from "@/lib/recurring/plans";
import { categoryLabel } from "@/lib/utils/category-label";
import { formatMonth } from "@/lib/utils/date";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";
import type { Category, TransactionRow } from "@/types";

/** Monthly (fixed-cost) categories a transaction touches, with the amount in each. */
export async function monthlyPortions(transaction: TransactionRow, categories: Category[]): Promise<Map<string, number>> {
  const monthly = new Set(categories.filter((c) => c.is_monthly).map((c) => c.id));
  const slices = (await categorySlicesFor(getSupabaseBrowserClient(), [transaction.id])).get(transaction.id) ?? [];
  const out = new Map<string, number>();
  let rest = numericToSatang(transaction.amount);
  for (const s of slices) {
    rest -= s.amountSatang;
    if (s.categoryId && monthly.has(s.categoryId)) out.set(s.categoryId, (out.get(s.categoryId) ?? 0) + s.amountSatang);
  }
  if (transaction.category_id && monthly.has(transaction.category_id) && rest > 0) out.set(transaction.category_id, (out.get(transaction.category_id) ?? 0) + rest);
  return out;
}

/** Links an expense (or its monthly-category part) to an instalment / monthly plan. */
export function PlanLinkDialog({ transaction, categories, onClose, onChanged }: { transaction: TransactionRow; categories: Category[]; onClose: () => void; onChanged: () => void }) {
  const [plans, setPlans] = useState<RecurringPlan[] | null>(null);
  const [links, setLinks] = useState<PlanPayment[]>([]);
  const [portions, setPortions] = useState<Map<string, number>>(new Map());
  const [showAll, setShowAll] = useState(false);
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [splitFor, setSplitFor] = useState<RecurringPlan | null>(null);
  const [planId, setPlanId] = useState("");
  const [period, setPeriod] = useState(periodOf(Number(transaction.transaction_date.slice(0, 4)), Number(transaction.transaction_date.slice(5, 7))).slice(0, 7));
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const total = numericToSatang(transaction.amount);

  async function load() {
    const supabase = getSupabaseBrowserClient();
    try {
      const [p, l, por, sh, ct] = await Promise.all([
        listRecurringPlans(supabase),
        listPlanPayments(supabase, { transactionIds: [transaction.id] }),
        monthlyPortions(transaction, categories),
        sharedExpenseIdsFor(supabase, [transaction.id]),
        listContacts(supabase),
      ]);
      setSharedId(sh.get(transaction.id) ?? null);
      setContacts(ct);
      setPlans(p);
      setLinks(l);
      setPortions(por);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load plans.");
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transaction.id]);

  const linkedSatang = links.reduce((a, l) => a + l.amountSatang, 0);
  const candidates = useMemo(() => {
    const all = (plans ?? []).filter((p) => p.isActive);
    return showAll ? all : all.filter((p) => p.categoryId && portions.has(p.categoryId));
  }, [plans, portions, showAll]);
  const planName = (id: string) => plans?.find((p) => p.id === id)?.name ?? "Plan";

  function choosePlan(id: string) {
    setPlanId(id);
    const plan = plans?.find((p) => p.id === id);
    if (!plan) return;
    const portion = plan.categoryId ? (portions.get(plan.categoryId) ?? total) : total;
    const room = Math.max(0, total - linkedSatang);
    setAmount(satangToDecimalString(Math.min(plan.monthlySatang, portion, room || portion)));
  }

  async function add() {
    const satang = parseUserAmountToSatang(amount);
    if (!planId || satang === null || satang <= 0) {
      setError("Choose a plan and enter an amount.");
      return;
    }
    setBusy(true);
    try {
      await linkPlanPayment(getSupabaseBrowserClient(), { planId, transactionId: transaction.id, amountSatang: satang, period: `${period}-01` });
      setPlanId("");
      setAmount("");
      setError(null);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not link the payment.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await unlinkPlanPayment(getSupabaseBrowserClient(), id);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the link.");
    }
  }

  const portionText = [...portions].map(([id, v]) => `${categoryLabel(categories.find((c) => c.id === id)?.name ?? "Category")} ${formatSatang(v)}`).join(", ");

  return (
    <Dialog title="Link to a monthly plan" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          {transaction.description} · {formatSatang(total)}
          {portionText ? ` · ${portionText}` : ""}
        </p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!plans ? (
          <Spinner />
        ) : (
          <>
            {links.length > 0 ? (
              <ul className="space-y-1">
                {links.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 rounded-lg bg-background px-3 py-1.5">
                    <span>
                      {planName(l.planId)} · {formatMonth(Number(l.period.slice(0, 4)), Number(l.period.slice(5, 7)))} · {formatSatang(l.amountSatang)}
                    </span>
                    <Button variant="ghost" aria-label="Remove link" onClick={() => void remove(l.id)}>
                      <X className="size-4" aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            {(() => {
              const sharing = plans.find((p) => p.shares.length > 0 && links.some((l) => l.planId === p.id));
              if (!sharing) return null;
              const names = sharing.shares.map((x) => contacts.find((c) => c.id === x.contactId)?.name ?? "Friend").join(", ");
              return sharedId ? (
                <p className="rounded-lg bg-primary-soft px-3 py-2 text-xs text-primary">
                  This payment is already shared with friends. Link their repayments from the Transactions or Shared page.
                </p>
              ) : (
                <div className="rounded-lg bg-background px-3 py-2">
                  <p className="mb-2 text-xs text-muted">
                    {sharing.name} is shared with {names}. Create the shared expense so you can link their repayment and track who has paid.
                  </p>
                  <Button variant="secondary" onClick={() => setSplitFor(sharing)}>
                    Split with {names}
                  </Button>
                </div>
              );
            })()}
            <Field label="Plan" htmlFor="pl-plan">
              <Select id="pl-plan" value={planId} onChange={(e) => choosePlan(e.target.value)}>
                <option value="">{candidates.length === 0 ? "No plan for this category yet" : "Choose a plan…"}</option>
                {candidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatSatang(p.monthlySatang)}/month{p.totalMonths ? ` · ${p.totalMonths} months` : " · every month"}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show plans of every category
            </label>
            <div className="flex gap-2">
              <div className="flex-1">
                <Field label="For month" htmlFor="pl-month">
                  <div className="flex gap-2">
                    <Select id="pl-month" aria-label="Month" value={period.slice(5, 7)} onChange={(e) => setPeriod(`${period.slice(0, 4)}-${e.target.value}`)}>
                      {Array.from({ length: 12 }, (_, i) => (
                        <option key={i} value={String(i + 1).padStart(2, "0")}>
                          {new Date(2000, i, 1).toLocaleString("en-GB", { month: "long" })}
                        </option>
                      ))}
                    </Select>
                    <Select aria-label="Year" value={period.slice(0, 4)} onChange={(e) => setPeriod(`${e.target.value}-${period.slice(5, 7)}`)}>
                      {Array.from({ length: 7 }, (_, i) => Number(transaction.transaction_date.slice(0, 4)) - 2 + i).map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </Select>
                  </div>
                </Field>
              </div>
              <div className="flex-1">
                <Field label="Amount paid to this plan" htmlFor="pl-amount">
                  <Input id="pl-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
              </div>
            </div>
            <p className="text-xs text-muted">Left to link on this transaction: {formatSatang(Math.max(0, total - linkedSatang))}</p>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => void add()} disabled={busy || !planId || !period}>
            Link
          </Button>
        </div>
      </div>
      {splitFor ? (
        <SplitDialog
          transaction={transaction}
          sharedExpenseId={null}
          presets={splitFor.shares.map((x) => ({ contactId: x.contactId, shareSatang: x.monthlyShareSatang }))}
          onClose={() => setSplitFor(null)}
          onSaved={() => {
            setSplitFor(null);
            void load();
            onChanged();
          }}
        />
      ) : null}
    </Dialog>
  );
}
