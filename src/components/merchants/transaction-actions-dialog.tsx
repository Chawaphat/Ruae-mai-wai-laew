"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, HandCoins, Split } from "lucide-react";
import { Alert, Button, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { CategoryChips } from "@/components/categories/category-chips";
import { SplitDialog } from "@/components/shared/split-dialog";
import { LinkIncomeDialog } from "@/components/shared/link-income-dialog";
import { SetTreatmentDialog } from "@/components/treatment/set-treatment-dialog";
import { TreatmentDetailDialog } from "@/components/treatment/treatment-detail-dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { updateTransactionCategory } from "@/lib/db/transactions";
import { linkedIncomeAmounts, sharedExpenseIdsFor } from "@/lib/db/shared";
import { treatmentTagsFor, type TransactionTreatmentTag } from "@/lib/db/treatments";
import { KIND_LABEL } from "@/lib/treatment/status";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import type { Category, TransactionRow } from "@/types";

/** The per-transaction actions of the Transactions page (category, split / repayment, treatment) in one dialog. */
export function TransactionActionsDialog({
  transaction,
  categories,
  onClose,
  onChanged,
}: {
  transaction: TransactionRow;
  categories: Category[];
  onClose: () => void;
  /** Called after anything changed, so the caller can refresh its lists. */
  onChanged: () => void;
}) {
  const [categoryId, setCategoryId] = useState(transaction.category_id);
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [linkedSatang, setLinkedSatang] = useState(0);
  const [tags, setTags] = useState<TransactionTreatmentTag[]>([]);
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sub, setSub] = useState<"split" | "link" | "treat" | { treatmentId: string } | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    Promise.all([sharedExpenseIdsFor(supabase, [transaction.id]), linkedIncomeAmounts(supabase, [transaction.id]), treatmentTagsFor(supabase, [transaction.id])])
      .then(([s, l, t]) => {
        if (!active) return;
        setSharedId(s.get(transaction.id) ?? null);
        setLinkedSatang(l.get(transaction.id) ?? 0);
        setTags(t.get(transaction.id) ?? []);
        setReady(true);
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load the transaction."));
    return () => {
      active = false;
    };
  }, [transaction.id, version]);

  const changed = useCallback(() => {
    setSub(null);
    setVersion((v) => v + 1);
    onChanged();
  }, [onChanged]);

  async function pickCategory(category: Category | null) {
    const previous = categoryId;
    setCategoryId(category?.id ?? null);
    try {
      await updateTransactionCategory(getSupabaseBrowserClient(), transaction.id, category?.id ?? null);
      setError(null);
      onChanged();
    } catch (e) {
      setCategoryId(previous);
      setError(e instanceof Error ? e.message : "Could not update the category.");
    }
  }

  const isIncome = transaction.transaction_type === "INCOME";
  const amountSatang = numericToSatang(transaction.amount);
  const fullyReimbursed = isIncome && linkedSatang >= amountSatang;

  return (
    <Dialog title="Transaction" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div>
          <div className="break-words font-medium">{transaction.description}</div>
          <div className="text-xs text-muted">
            {formatDate(transaction.transaction_date)} · {isIncome ? "+" : "−"}
            {formatSatang(amountSatang)}
          </div>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!ready && !error ? <Spinner label="Loading" /> : null}
        {ready ? (
          <>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => tag.isSavings ? (
                <span key={tag.treatmentId} className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                  Savings
                </span>
              ) : (
                <button
                  key={tag.treatmentId}
                  type="button"
                  className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium"
                  onClick={() => setSub({ treatmentId: tag.treatmentId })}
                >
                  {KIND_LABEL[tag.kind]}
                  {tag.amountSatang < amountSatang ? " · partial" : ""}
                </button>
              ))}
              {sharedId ? <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted">Shared expense</span> : null}
              {linkedSatang > 0 ? <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted">Reimbursement {formatSatang(linkedSatang)}</span> : null}
            </div>
            <div>
              <div className="mb-1.5 text-xs uppercase text-muted">Category</div>
              {fullyReimbursed ? (
                <p className="text-xs text-muted">Fully linked to shared expenses, so no category is needed.</p>
              ) : (
                <CategoryChips categories={categories} type={transaction.transaction_type} value={categoryId} label={`Category for ${transaction.description}`} onChange={(c) => void pickCategory(c)} />
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {isIncome ? (
                <Button variant="secondary" onClick={() => setSub("link")}>
                  <HandCoins className="mr-1.5 inline size-4" aria-hidden />
                  Link as repayment
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => setSub("split")}>
                  <Split className="mr-1.5 inline size-4" aria-hidden />
                  {sharedId ? "Edit split" : "Split expense"}
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSub("treat")}>
                <ArrowLeftRight className="mr-1.5 inline size-4" aria-hidden />
                Set treatment
              </Button>
            </div>
          </>
        ) : null}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      {sub === "split" ? <SplitDialog transaction={transaction} sharedExpenseId={sharedId} onClose={() => setSub(null)} onSaved={changed} /> : null}
      {sub === "link" ? <LinkIncomeDialog transaction={transaction} availableSatang={amountSatang - linkedSatang} onClose={() => setSub(null)} onSaved={changed} /> : null}
      {sub === "treat" ? <SetTreatmentDialog transaction={transaction} onClose={() => setSub(null)} onSaved={changed} /> : null}
      {typeof sub === "object" && sub ? <TreatmentDetailDialog treatmentId={sub.treatmentId} onClose={() => setSub(null)} onChanged={changed} /> : null}
    </Dialog>
  );
}
