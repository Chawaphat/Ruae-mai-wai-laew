"use client";

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Alert, Button, Input, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { TreatmentForm } from "@/components/treatment/treatment-form";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { activeDrafts, listTreatments, setTransactionAllocations, sharedCommittedSatang, type TreatmentSummary } from "@/lib/db/treatments";
import { PROBLEM_MESSAGES, remainingSatang, validateDrafts, type DraftAllocation } from "@/lib/treatment/allocations";
import { KIND_LABEL } from "@/lib/treatment/status";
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
  onSaved: () => void;
  /** "split" frames the dialog around splitting the amount between categories. */
  mode?: "treatment" | "split";
}) {
  const { categories } = useCategories();
  const total = numericToSatang(transaction.amount);
  const [treatments, setTreatments] = useState<TreatmentSummary[] | null>(null);
  const [committed, setCommitted] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    Promise.all([listTreatments(supabase), sharedCommittedSatang(supabase, transaction.id), activeDrafts(supabase, transaction.id)])
      .then(([t, c, d]) => {
        setTreatments(t);
        setCommitted(c);
        setRows(
          d.map((x) => ({ key: ++keySeed, target: x.treatmentId ?? "", categoryId: x.categoryId ?? "", amount: satangToDecimalString(x.amountSatang) })),
        );
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load treatments."));
  }, [transaction.id]);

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
  const addRow = (target: string) =>
    setRows((rs) => [...rs, { key: ++keySeed, target, categoryId: "", amount: satangToDecimalString(Math.max(left, 0)) }]);

  async function save() {
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      await setTransactionAllocations(getSupabaseBrowserClient(), transaction.id, drafts);
      onSaved();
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
    <Dialog title={mode === "split" ? "Split by category" : "Set treatment"} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <p>
          {transaction.description} · {formatDate(transaction.transaction_date)} · <strong>{formatSatang(total)}</strong>
        </p>
        {mode === "split" ? (
          <p className="text-muted">
            Divide this {transaction.transaction_type === "INCOME" ? "income" : "payment"} between categories, e.g. 1,000 into Food 400 and Shopping 600. Add a category part for each
            slice; anything left over stays in the transaction&apos;s own category. For {transaction.transaction_type === "INCOME" ? "a lump-sum transfer from a friend, link it to several shared expenses instead" : "money that is not really yours, use a treatment"}.
          </p>
        ) : null}
        {mode === "split" && left <= 0 && drafts.some((d) => d.categoryId) ? (
          <Alert tone="warning">
            The parts use up the whole amount, so the transaction&apos;s own category is left with nothing. Remove the largest part and set that category on the transaction instead; otherwise a Shared expense cannot be saved.
          </Alert>
        ) : null}
        <p className="text-muted">
          Split this transaction between treatments (money that is not really yours, or moves between your accounts) and your own
          spending. Anything left unallocated stays normal personal {transaction.transaction_type === "INCOME" ? "income" : "spending"}.
        </p>
        {committed > 0 ? <p className="text-muted">{formatSatang(committed)} is already used by Shared Expenses.</p> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!treatments && !error ? <Spinner /> : null}
        {treatments ? (
          <>
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2">
                  <Select aria-label="Treatment" className="min-w-40 flex-1" value={r.target} onChange={(e) => update(r.key, { target: e.target.value })}>
                    <option value="">Personal (my own)</option>
                    {usable.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} · {KIND_LABEL[t.kind]}
                      </option>
                    ))}
                  </Select>
                  {!r.target ? (
                    <Select aria-label="Category" className="min-w-36 flex-1" value={r.categoryId} onChange={(e) => update(r.key, { categoryId: e.target.value })}>
                      <option value="">Uncategorized</option>
                      {typeCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {categoryLabel(c.name)}
                        </option>
                      ))}
                    </Select>
                  ) : null}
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
              <Button variant="secondary" onClick={() => setCreating(true)}>
                <Plus className="size-4" aria-hidden /> New treatment
              </Button>
              {usable.length > 0 ? (
                <Button variant="secondary" onClick={() => addRow(usable[0].id)}>
                  <Plus className="size-4" aria-hidden /> Existing treatment
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => addRow("")}>
                <Plus className="size-4" aria-hidden /> Category part
              </Button>
            </div>
            <p className={left < 0 ? "text-danger" : "text-muted"}>
              Left as normal personal {transaction.transaction_type === "INCOME" ? "income" : "spending"}: <strong>{formatSatang(Math.max(left, 0))}</strong>
            </p>
            {problem ? <Alert tone="danger">{PROBLEM_MESSAGES[problem]}</Alert> : null}
            <p className="text-muted">
              Received too much? Keep it outstanding on the treatment, add a Category part, move it to another
              treatment, or link a later outgoing transaction to return it.
            </p>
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
