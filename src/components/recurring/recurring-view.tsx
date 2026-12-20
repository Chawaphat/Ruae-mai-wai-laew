"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { Alert, Button, Card, EmptyState, Field, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { deleteRecurringPlan, listPlanPayments, listRecurringPlans, saveRecurringPlan, type PlanPayment, type RecurringPlan } from "@/lib/db/recurring";
import { listContacts, type Contact } from "@/lib/db/shared";
import { useCategories } from "@/hooks/use-categories";
import { commitmentFor, dueSatang, installmentNumber, isDueIn, monthlyFromTotal, monthsAfter, myShareSatang, paymentStatus, periodOf } from "@/lib/recurring/plans";
import { planTerms } from "./monthly-commitments-card";
import { PlanDetailDialog } from "./plan-detail-dialog";
import { StatusBadge } from "./status-badge";
import { categoryLabel } from "@/lib/utils/category-label";
import { formatDate, formatMonth, pad2 } from "@/lib/utils/date";
import { formatSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function RecurringView() {
  const { categories } = useCategories();
  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RecurringPlan | "new" | null>(null);
  const [deleting, setDeleting] = useState<RecurringPlan | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const [detail, setDetail] = useState<RecurringPlan | null>(null);
  const [payments, setPayments] = useState<PlanPayment[]>([]);
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;

  const load = useCallback(async () => {
    try {
      const supabase = getSupabaseBrowserClient();
      const [p, c, pay] = await Promise.all([listRecurringPlans(supabase), listContacts(supabase), listPlanPayments(supabase)]);
      setPlans(p);
      setPayments(pay);
      setContacts(c);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load monthly plans.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const commitment = useMemo(() => commitmentFor(plans.map(planTerms), year, month), [plans, year, month]);
  const catName = (id: string | null) => categoryLabel(categories.find((c) => c.id === id)?.name ?? "Uncategorized");
  const contactName = (id: string) => contacts.find((c) => c.id === id)?.name ?? "Friend";

  const isEnded = (p: RecurringPlan) => p.totalMonths !== null && installmentNumber(p.startDate, year, month) > p.totalMonths;
  const visible = plans.filter((p) => showEnded || (p.isActive && !isEnded(p)));

  async function remove() {
    if (!deleting) return;
    try {
      await deleteRecurringPlan(getSupabaseBrowserClient(), deleting.id);
      setDeleting(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the plan.");
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Monthly plans"
        description="Instalments and bills you pay every month, optionally shared with friends. Plans are for planning only: they never create transactions. Mark categories as Monthly fixed cost on the Categories page to compare plans with real spending on the Dashboard."
        action={
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" aria-hidden /> New plan
          </Button>
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {loading ? (
        <Spinner />
      ) : (
        <>
          <Card className="grid grid-cols-2 gap-3 p-4 text-sm lg:grid-cols-4">
            <div>
              <div className="text-xs text-muted">Due in {formatMonth(year, month)}</div>
              <div className="text-lg font-semibold">{formatSatang(commitment.totalSatang)}</div>
            </div>
            <div>
              <div className="text-xs text-muted">Your share</div>
              <div className="text-lg font-semibold">{formatSatang(commitment.mineSatang)}</div>
            </div>
            <div>
              <div className="text-xs text-muted">Friends&apos; share</div>
              <div className="text-lg font-semibold">{formatSatang(commitment.friendsSatang)}</div>
            </div>
            <div>
              <div className="text-xs text-muted">Plans due</div>
              <div className="text-lg font-semibold">{commitment.count}</div>
            </div>
          </Card>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} /> Show ended and paused plans
          </label>
          {visible.length === 0 ? (
            <EmptyState title="No monthly plans" description="Add an instalment or a monthly bill to plan your cash flow." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {visible.map((p) => {
                const terms = planTerms(p);
                const n = installmentNumber(p.startDate, year, month);
                const left = monthsAfter(terms, year, month);
                const paid = payments.filter((x) => x.planId === p.id && x.period === periodOf(year, month)).reduce((a, x) => a + x.amountSatang, 0);
                return (
                  <Card key={p.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium">
                          <button type="button" className="text-left hover:underline" onClick={() => setDetail(p)}>
                            {p.name}
                          </button>
                          {!p.isActive ? <span className="ml-2 text-xs text-muted">(paused)</span> : isEnded(p) ? <span className="ml-2 text-xs text-muted">(ended)</span> : null}
                        </div>
                        <div className="text-xs text-muted">
                          {catName(p.categoryId)} · starts {formatDate(p.startDate)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xl font-semibold">{formatSatang(p.monthlySatang)}</div>
                        <div className="text-xs text-muted">per month</div>
                      </div>
                    </div>
                    <div className="text-sm">
                      {p.totalMonths === null ? (
                        <span>Ongoing every month</span>
                      ) : (
                        <span>
                          {n < 1 ? `Starts in ${1 - n} month${1 - n === 1 ? "" : "s"}` : `Payment ${Math.min(n, p.totalMonths)} of ${p.totalMonths}`}
                          {left !== null && n >= 1 ? ` · ${left} left` : ""}
                          {p.totalSatang !== null ? ` · total ${formatSatang(p.totalSatang)}` : ""}
                        </span>
                      )}
                      {isDueIn(terms, year, month) ? (
                        <span className="ml-2 inline-flex items-center gap-1.5">
                          <StatusBadge status={paymentStatus(terms, year, month, paid, { year, month })} />
                          <span className="text-xs text-muted">
                            {formatSatang(paid)} / {formatSatang(dueSatang(terms))} this month
                          </span>
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs text-muted">
                      Your share {formatSatang(myShareSatang(terms))}
                      {p.shares.length > 0 ? ` · ${p.shares.map((s) => `${contactName(s.contactId)} ${formatSatang(s.monthlyShareSatang)}`).join(", ")}` : ""}
                    </div>
                    {p.note ? <div className="text-xs text-muted">{p.note}</div> : null}
                    <div className="flex justify-end gap-1">
                      <Button variant="secondary" onClick={() => setDetail(p)}>
                        Details
                      </Button>
                      <Button variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}>
                        <Trash2 className="size-4 text-danger" aria-hidden />
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
      {detail ? <PlanDetailDialog plan={detail} onClose={() => setDetail(null)} onChanged={() => void load()} /> : null}
      {editing ? (
        <PlanDialog
          plan={editing === "new" ? null : editing}
          contacts={contacts.filter((c) => !c.is_archived)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
      {deleting ? (
        <Dialog title="Delete plan?" onClose={() => setDeleting(null)}>
          <p className="text-sm">“{deleting.name}” will be deleted. Your transactions are not affected.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

interface ShareRow {
  key: number;
  contactId: string;
  amount: string;
}
let keySeed = 0;

function PlanDialog({ plan, contacts, onClose, onSaved }: { plan: RecurringPlan | null; contacts: Contact[]; onClose: () => void; onSaved: () => void }) {
  const { categories } = useCategories();
  const expense = categories.filter((c) => c.type === "EXPENSE");
  const [name, setName] = useState(plan?.name ?? "");
  const [categoryId, setCategoryId] = useState(plan?.categoryId ?? "");
  const [fixed, setFixed] = useState(plan ? plan.totalMonths !== null : true);
  const [total, setTotal] = useState(plan?.totalSatang ? satangToDecimalString(plan.totalSatang) : "");
  const [months, setMonths] = useState(plan?.totalMonths ? String(plan.totalMonths) : "");
  const [monthly, setMonthly] = useState(plan ? satangToDecimalString(plan.monthlySatang) : "");
  const [start, setStart] = useState(plan?.startDate ?? todayIso());
  const [note, setNote] = useState(plan?.note ?? "");
  const [active, setActive] = useState(plan?.isActive ?? true);
  const [shares, setShares] = useState<ShareRow[]>(
    (plan?.shares ?? []).map((s) => ({ key: ++keySeed, contactId: s.contactId, amount: satangToDecimalString(s.monthlyShareSatang) })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Default the category to the first monthly one for new plans.
  useEffect(() => {
    if (!plan && !categoryId) {
      const first = expense.find((c) => c.is_monthly);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (first) setCategoryId(first.id);
    }
  }, [expense, plan, categoryId]);

  const totalSatang = parseUserAmountToSatang(total);
  const monthsNum = Number(months);
  const monthsOk = Number.isInteger(monthsNum) && monthsNum > 0 && monthsNum <= 600;
  const monthlySatang = fixed ? (totalSatang && monthsOk ? monthlyFromTotal(totalSatang, monthsNum) : null) : parseUserAmountToSatang(monthly);
  const shareSatang = shares.map((s) => parseUserAmountToSatang(s.amount));
  const sharesSum = shareSatang.reduce<number>((a, v) => a + (v ?? 0), 0);
  const ids = shares.map((s) => s.contactId);
  const problem =
    name.trim() === ""
      ? "Name is required."
      : !monthlySatang || monthlySatang <= 0
        ? fixed
          ? "Enter the total amount and the number of months."
          : "Enter the monthly amount."
        : shareSatang.some((v) => v === null || v <= 0) || ids.some((id) => !id)
          ? "Each friend needs a contact and an amount."
          : new Set(ids).size !== ids.length
            ? "A friend can only appear once."
            : sharesSum > monthlySatang
              ? "Friends' shares are more than the monthly amount."
              : null;

  function splitEqually() {
    if (!monthlySatang || shares.length === 0) return;
    const people = shares.length + 1;
    const each = Math.floor(monthlySatang / people);
    setShares((rs) => rs.map((r) => ({ ...r, amount: satangToDecimalString(each) })));
  }

  async function save() {
    if (problem || !monthlySatang) return;
    setBusy(true);
    try {
      await saveRecurringPlan(getSupabaseBrowserClient(), {
        id: plan?.id ?? null,
        name,
        categoryId: categoryId || null,
        monthlySatang,
        totalSatang: fixed ? totalSatang : null,
        totalMonths: fixed ? monthsNum : null,
        startDate: start,
        note,
        isActive: active,
        shares: shares.map((s, i) => ({ contactId: s.contactId, monthlyShareSatang: shareSatang[i] as number })),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the plan.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={plan ? "Edit plan" : "New monthly plan"} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Name" htmlFor="rp-name">
          <Input id="rp-name" value={name} maxLength={80} placeholder="e.g. Phone instalment, Netflix" onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Category" htmlFor="rp-cat">
          <Select id="rp-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">No category</option>
            {expense.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c.name)}
                {c.is_monthly ? " · monthly" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex gap-4" role="radiogroup" aria-label="Plan type">
          <label className="flex items-center gap-2">
            <input type="radio" name="rp-kind" checked={fixed} onChange={() => setFixed(true)} /> Fixed number of months
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="rp-kind" checked={!fixed} onChange={() => setFixed(false)} /> Ongoing every month
          </label>
        </div>
        {fixed ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Total amount" htmlFor="rp-total">
              <Input id="rp-total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
            </Field>
            <Field label="Months" htmlFor="rp-months">
              <Input id="rp-months" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
            </Field>
            <p className="col-span-2 text-xs text-muted">{monthlySatang ? `Monthly payment: ${formatSatang(monthlySatang)}` : "Monthly payment is total ÷ months."}</p>
          </div>
        ) : (
          <Field label="Monthly amount" htmlFor="rp-monthly">
            <Input id="rp-monthly" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
          </Field>
        )}
        <Field label="First payment date" htmlFor="rp-start">
          <Input id="rp-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium">Friends sharing this plan</span>
            <div className="flex gap-1">
              {shares.length > 0 ? (
                <Button variant="ghost" onClick={splitEqually}>
                  Split equally
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => setShares((rs) => [...rs, { key: ++keySeed, contactId: "", amount: "" }])} disabled={contacts.length === 0}>
                <Plus className="size-4" aria-hidden /> Add friend
              </Button>
            </div>
          </div>
          {shares.map((r) => (
            <div key={r.key} className="flex items-center gap-2">
              <div className="min-w-0 flex-1"><Select aria-label="Friend" value={r.contactId} onChange={(e) => setShares((rs) => rs.map((x) => (x.key === r.key ? { ...x, contactId: e.target.value } : x)))}>
                <option value="">Choose…</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select></div>
              <div className="w-32 shrink-0"><Input aria-label="Monthly share" inputMode="decimal" placeholder="per month" value={r.amount} onChange={(e) => setShares((rs) => rs.map((x) => (x.key === r.key ? { ...x, amount: e.target.value } : x)))} /></div>
              <Button variant="ghost" aria-label="Remove friend" onClick={() => setShares((rs) => rs.filter((x) => x.key !== r.key))}>
                <X className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
          {monthlySatang ? <p className="text-xs text-muted">Your share: {formatSatang(Math.max(0, monthlySatang - sharesSum))} per month</p> : null}
        </div>

        <Field label="Note (optional)" htmlFor="rp-note">
          <Input id="rp-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active (untick to pause)
        </label>
        {problem && (name.trim() !== "" || shares.length > 0) ? <p className="text-xs text-danger">{problem}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || problem !== null}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
