"use client";

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Alert, Button, Input, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { CategoryIcon } from "@/components/categories/category-icon";
import { TreatmentForm } from "@/components/treatment/treatment-form";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { updateTransactionCategory } from "@/lib/db/transactions";
import { activeDrafts, listTreatments, savingsTreatmentIds, setTransactionAllocations, sharedCommittedSatang, type TreatmentSummary } from "@/lib/db/treatments";
import { PROBLEM_MESSAGES, remainingSatang, validateDrafts, type DraftAllocation } from "@/lib/treatment/allocations";
import { KIND_LABEL } from "@/lib/treatment/status";
import { cn } from "@/lib/utils/cn";
import { categoryLabel } from "@/lib/utils/category-label";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

interface Row {
  key: number;
  /** Treatment id, or "" for a personal slice. */
  target: string;
  categoryId: string;
  amount: string;
}

let keySeed = 0;

/** Sets which part of a transaction belongs to a treatment and which part stays personal. */
export function SetTreatmentDialog({
  transaction,
  onClose,
  onSaved,
  mode = "treatment",
}: {
  transaction: TransactionRow;
  onClose: () => void;
  onSaved: (result?: { baseCategoryId: string | null; monthly: boolean }) => void;
  /** "split" edits the category parts only; "treatment" edits the treatment parts only. The other kind is kept as is. */
  mode?: "treatment" | "split";
}) {
  const { categories } = useCategories();
  const total = numericToSatang(transaction.amount);
  const income = transaction.transaction_type === "INCOME";
  const [treatments, setTreatments] = useState<TreatmentSummary[] | null>(null);
  const [committed, setCommitted] = useState(0);
  const [baseCategory, setBaseCategory] = useState(transaction.category_id ?? "");
  const [kept, setKept] = useState<DraftAllocation[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    Promise.all([listTreatments(supabase), sharedCommittedSatang(supabase, transaction.id), activeDrafts(supabase, transaction.id), savingsTreatmentIds(supabase)])
      .then(([t, c, all, savings]) => {
        // Savings deposits are managed from the savings category, and the other kind of part from its own tab.
        const editable = (x: DraftAllocation) => (mode === "split" ? !x.treatmentId : Boolean(x.treatmentId) && !savings.has(x.treatmentId as string));
        const d = all.filter(editable);
        const others = all.filter((x) => !editable(x));
        setTreatments(t);
        setKept(others);
        setCommitted(c + others.reduce((a, x) => a + x.amountSatang, 0));
        if (mode === "split" && !transaction.category_id && d.length > 0) {
          setBaseCategory(d[0].categoryId ?? "");
          d.shift();
        }
        setRows(
          d.map((x) => ({ key: ++keySeed, target: x.treatmentId ?? "", categoryId: x.categoryId ?? "", amount: satangToDecimalString(x.amountSatang) })),
        );
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load treatments."));
  }, [transaction.id, transaction.category_id, mode]);

  const usable = (treatments ?? []).filter((t) => !t.is_cancelled);
  const drafts: DraftAllocation[] = rows.map((r) => ({
    treatmentId: r.target || null,
    categoryId: r.target ? null : r.categoryId || null,
    amountSatang: parseUserAmountToSatang(r.amount) ?? 0,
  }));
  const problem = validateDrafts(total, committed, drafts);
  const left = remainingSatang(total, committed, drafts);
  const typeCategories = categories.filter((c) => c.type === transaction.transaction_type);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const fill = (key: number) => {
    const others = rows.filter((r) => r.key !== key).reduce((a, r) => a + (parseUserAmountToSatang(r.amount) ?? 0), 0);
    update(key, { amount: satangToDecimalString(Math.max(total - committed - others, 0)) });
  };
  const toggleCategory = (id: string) => {
    if (id === baseCategory) {
      const [first, ...others] = rows;
      setBaseCategory(first?.categoryId ?? "");
      setRows(others);
    } else if (rows.some((x) => x.categoryId === id)) {
      setRows((rs) => rs.filter((x) => x.categoryId !== id));
    } else if (!baseCategory) {
      setBaseCategory(id);
    } else {
      setRows((rs) => [...rs, { key: ++keySeed, target: "", categoryId: id, amount: satangToDecimalString(Math.floor(Math.max(left, 0) / 2)) }]);
    }
  };
  const addRow = (target: string) =>
    setRows((rs) => [...rs, { key: ++keySeed, target, categoryId: "", amount: satangToDecimalString(Math.max(left, 0)) }]);

  async function save() {
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabaseBrowserClient();
      await setTransactionAllocations(supabase, transaction.id, [...drafts, ...kept]);
      if (mode === "split" && baseCategory !== (transaction.category_id ?? "")) await updateTransactionCategory(supabase, transaction.id, baseCategory || null);
      const monthly = [baseCategory, ...drafts.map((d) => d.categoryId)].some((id) => id && categories.find((c) => c.id === id)?.is_monthly);
      onSaved({ baseCategoryId: baseCategory || null, monthly });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  if (creating) {
    return (
      <Dialog title="New treatment" onClose={() => setCreating(false)}>
        <TreatmentForm
          defaultTitle={transaction.description}
          onCancel={() => setCreating(false)}
          onSaved={(id) => {
            void listTreatments(getSupabaseBrowserClient()).then((t) => {
              setTreatments(t);
              addRow(id);
              setCreating(false);
            });
          }}
        />
      </Dialog>
    );
  }

  return (
    <Dialog title={mode === "split" ? "Split by category" : "Treatment"} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <p>
          {transaction.description} · {formatDate(transaction.transaction_date)} · <strong>{formatSatang(total)}</strong>
        </p>
        {mode === "split" ? (
          <p className="text-muted">
            Tap the categories this {income ? "income" : "payment"} belongs to (green = selected). With more than one, enter an amount for each; the first one you picked takes the rest.
          </p>
        ) : (
          <p className="text-muted">
            Treatments are for money that is not really yours: pass-through money for someone else, or a transfer between your own accounts. The rest stays normal
            {income ? " income" : " spending"}.
          </p>
        )}
        {committed > 0 ? <p className="text-muted">{formatSatang(committed)} is already used by other parts of this transaction (Shared Expenses, Savings, treatments or category parts).</p> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!treatments && !error ? <Spinner /> : null}
        {treatments ? (
          <>
            {mode === "split" ? (
              <div role="group" aria-label="Categories of this transaction" className="flex flex-wrap gap-1.5">
                {typeCategories.map((c) => {
                  const on = c.id === baseCategory || rows.some((x) => x.categoryId === c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleCategory(c.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 text-xs transition-colors",
                        on ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface text-muted hover:border-primary hover:text-foreground",
                      )}
                    >
                      <span className="scale-75">
                        <CategoryIcon name={c.icon} color={c.color} />
                      </span>
                      {c.name}
                      {on ? <span aria-hidden>✓</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <ul className="space-y-2">
              {mode === "split" && baseCategory ? (
                <li className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2">
                  <span className="min-w-40 flex-1 font-medium">{categoryLabel(typeCategories.find((c) => c.id === baseCategory)?.name ?? "")}</span>
                  <span className={cn("w-28 px-3", left < 0 && "text-danger")}>{formatSatang(Math.max(left, 0))}</span>
                  <span className="text-xs text-muted">the rest</span>
                </li>
              ) : null}
              {rows.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2">
                  {mode === "split" ? (
                    <span className="min-w-40 flex-1 font-medium">{categoryLabel(typeCategories.find((c) => c.id === r.categoryId)?.name ?? "")}</span>
                  ) : (
                    <Select aria-label="Treatment" className="min-w-40 flex-1" value={r.target} onChange={(e) => update(r.key, { target: e.target.value })}>
                      {usable.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} · {KIND_LABEL[t.kind]}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Input aria-label="Amount" className="w-28" inputMode="decimal" value={r.amount} onChange={(e) => update(r.key, { amount: e.target.value })} />
                  <Button variant="ghost" onClick={() => fill(r.key)} title="Use the remaining amount">
                    Max
                  </Button>
                  <Button variant="ghost" aria-label="Remove row" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <X className="size-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {mode === "split" ? null : (
                <>
                  <Button variant="secondary" onClick={() => setCreating(true)}>
                    <Plus className="size-4" aria-hidden /> New treatment
                  </Button>
                  {usable.length > 0 ? (
                    <Button variant="secondary" onClick={() => addRow(usable[0].id)}>
                      <Plus className="size-4" aria-hidden /> Existing treatment
                    </Button>
                  ) : null}
                </>
              )}
            </div>
            {mode === "split" ? null : (
              <p className={left < 0 ? "text-danger" : "text-muted"}>
                Left as normal {income ? "income" : "spending"}: <strong>{formatSatang(Math.max(left, 0))}</strong>
              </p>
            )}
            {problem ? <Alert tone="danger">{PROBLEM_MESSAGES[problem]}</Alert> : null}
          </>
        ) : null}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !treatments || problem !== null}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
