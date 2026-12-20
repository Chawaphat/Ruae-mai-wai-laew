"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp, HandCoins, Pencil, CalendarClock, Plus, Scissors, Split, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { CategoryChips } from "@/components/categories/category-chips";
import { PeriodSelector } from "@/components/ui/period-selector";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { addManualTransaction, deleteTransaction, queryTransactions, updateTransaction, updateTransactionCategory, type SortField } from "@/lib/db/transactions";
import { SplitDialog } from "@/components/shared/split-dialog";
import { LinkIncomeDialog } from "@/components/shared/link-income-dialog";
import { SettlementsDialog } from "@/components/shared/settlements-dialog";
import { SetTreatmentDialog } from "@/components/treatment/set-treatment-dialog";
import { TreatmentDetailDialog } from "@/components/treatment/treatment-detail-dialog";
import { PlanLinkDialog } from "@/components/recurring/plan-link-dialog";
import { listPlanPayments, listRecurringPlans, type PlanPayment, type RecurringPlan } from "@/lib/db/recurring";
import { categorySlicesFor, treatmentTagsFor, type CategorySlice, type TransactionTreatmentTag } from "@/lib/db/treatments";
import { KIND_LABEL } from "@/lib/treatment/status";
import { linkedIncomeAmounts, sharedExpenseIdsFor, sharedStatusesFor, type SharedStatus } from "@/lib/db/shared";
import { categoriesForType } from "@/lib/utils/bulk-categorize";
import { formatDate, formatMonth, formatTime, pad2 } from "@/lib/utils/date";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";
import { categoryLabel } from "@/lib/utils/category-label";
import { cn } from "@/lib/utils/cn";
import type { Category, TransactionRow, TransactionType } from "@/types";

const PAGE_SIZE = 25;

export function TransactionsView() {
  const now = new Date();
  const { categories } = useCategories();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState<number | null>(now.getMonth() + 1);
  const [type, setType] = useState<TransactionType | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [hideTreatment, setHideTreatment] = useState<"" | "PASS_THROUGH" | "TRANSFER" | "REIMBURSEMENT" | "ALL">("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [sortField, setSortField] = useState<SortField>("transaction_date");
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<TransactionRow | null>(null);
  const [deleting, setDeleting] = useState<TransactionRow | null>(null);
  const [version, setVersion] = useState(0);
  const [sharedIds, setSharedIds] = useState<Map<string, string>>(new Map());
  const [sharedStatus, setSharedStatus] = useState<Map<string, SharedStatus>>(new Map());
  const [linked, setLinked] = useState<Map<string, number>>(new Map());
  const [linking, setLinking] = useState<TransactionRow | null>(null);
  const [viewShared, setViewShared] = useState<string | null>(null);
  const [tags, setTags] = useState<Map<string, TransactionTreatmentTag[]>>(new Map());
  const [planDialog, setPlanDialog] = useState<TransactionRow | null>(null);
  const [planLinks, setPlanLinks] = useState<Map<string, PlanPayment[]>>(new Map());
  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [slices, setSlices] = useState<Map<string, CategorySlice[]>>(new Map());
  const [splitting, setSplitting] = useState<TransactionRow | null>(null);
  const [catSplitting, setCatSplitting] = useState<TransactionRow | null>(null);
  const [treating, setTreating] = useState<TransactionRow | null>(null);
  const [viewTreatment, setViewTreatment] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    queryTransactions(getSupabaseBrowserClient(), {
      year,
      month,
      type: type || null,
      categoryId: categoryId || null,
      hideTreatment: hideTreatment || null,
      search,
      sortField,
      ascending,
      page,
      pageSize: PAGE_SIZE,
    })
      .then((r) => {
        if (!active) return;
        setRows(r.rows);
        setTotal(r.total);
        setError(null);
        const supabase = getSupabaseBrowserClient();
        const ids = r.rows.map((x) => x.id);
        return Promise.all([sharedExpenseIdsFor(supabase, ids), linkedIncomeAmounts(supabase, ids), treatmentTagsFor(supabase, ids), sharedStatusesFor(supabase, ids), categorySlicesFor(supabase, ids), listPlanPayments(supabase, { transactionIds: ids }), listRecurringPlans(supabase)]).then(([s, l, tg, st, sl, pl, pn]) => {
          setSlices(sl);
          const byTx = new Map<string, PlanPayment[]>();
          for (const x of pl) byTx.set(x.transactionId, [...(byTx.get(x.transactionId) ?? []), x]);
          setPlanLinks(byTx);
          setPlans(pn);
          if (!active) return;
          setSharedIds(s);
          setSharedStatus(st);
          setLinked(l);
          setTags(tg);
        });
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load transactions."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [year, month, type, categoryId, hideTreatment, search, sortField, ascending, page, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name;
  const catLabel = (id: string | null) => {
    const name = catName(id);
    return name ? categoryLabel(name) : "Uncategorized";
  };

  function toggleSort(field: SortField) {
    if (sortField === field) setAscending(!ascending);
    else {
      setSortField(field);
      setAscending(false);
    }
    setPage(1);
  }

  const isMonthlyRow = (t: TransactionRow) =>
    [t.category_id, ...(slices.get(t.id) ?? []).map((s) => s.categoryId)].some((id) => id && categories.find((c) => c.id === id)?.is_monthly);

  async function quickCategory(row: TransactionRow, category: Category | null) {
    const previous = row.category_id;
    const next = category?.id ?? null;
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, category_id: next } : r)));
    try {
      await updateTransactionCategory(getSupabaseBrowserClient(), row.id, next);
      setError(null);
      if (category?.is_monthly && row.transaction_type === "EXPENSE") setPlanDialog({ ...row, category_id: next });
    } catch (e) {
      setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, category_id: previous } : r)));
      setError(e instanceof Error ? e.message : "Could not update the category.");
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteTransaction(getSupabaseBrowserClient(), deleting.id);
      setDeleting(null);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the transaction.");
      setDeleting(null);
    }
  }

  const SortIcon = ascending ? ArrowUp : ArrowDown;

  return (
    <>
      <PageHeader
        title="Transactions"
        description={`${total} transaction${total === 1 ? "" : "s"}`}
        action={
          <Button onClick={() => setAdding(true)}>
            <Plus className="mr-1.5 inline size-4" aria-hidden /> Add transaction
          </Button>
        }
      />

      <Card className="mb-4 flex flex-wrap items-end gap-3">
        <PeriodSelector
          year={year}
          month={month}
          onChange={(y, m) => {
            setYear(y);
            setMonth(m);
            setPage(1);
          }}
        />
        <Select
          aria-label="Type"
          className="w-36"
          value={type}
          onChange={(e) => {
            setType(e.target.value as TransactionType | "");
            setPage(1);
          }}
        >
          <option value="">All types</option>
          <option value="INCOME">Income</option>
          <option value="EXPENSE">Expense</option>
        </Select>
        <Select
          aria-label="Category"
          className="w-44"
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          <option value="none">Uncategorized</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryLabel(c.name)} · {c.type === "INCOME" ? "รายรับ" : "รายจ่าย"}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Treatment"
          className="w-64"
          value={hideTreatment}
          onChange={(e) => {
            setHideTreatment(e.target.value as typeof hideTreatment);
            setPage(1);
          }}
        >
          <option value="">Show all treatments</option>
          <option value="PASS_THROUGH">Hide Pass-through</option>
          <option value="TRANSFER">Hide Own-account transfer</option>
          <option value="REIMBURSEMENT">Hide Reimbursement (fully linked)</option>
          <option value="ALL">Hide all</option>
        </Select>
        <Input
          aria-label="Search descriptions"
          placeholder="Search description"
          className="w-56"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </Card>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {loading && rows.length === 0 ? <Spinner /> : null}
      {!loading && rows.length === 0 && !error ? (
        <EmptyState title="No transactions found" description="Try changing the filters, or import a statement." />
      ) : null}

      {rows.length > 0 ? (
        <div className={cn("overflow-x-auto rounded-xl border border-border bg-surface", loading && "opacity-60")}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border bg-background text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2" aria-sort={sortField === "transaction_date" ? (ascending ? "ascending" : "descending") : "none"}>
                  <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={() => toggleSort("transaction_date")}>
                    Date {sortField === "transaction_date" ? <SortIcon className="size-3" aria-hidden /> : null}
                  </button>
                </th>
                <th className="px-3 py-2">Description</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2 text-right" aria-sort={sortField === "amount" ? (ascending ? "ascending" : "descending") : "none"}>
                  <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={() => toggleSort("amount")}>
                    Amount {sortField === "amount" ? <SortIcon className="size-3" aria-hidden /> : null}
                  </button>
                </th>
                <th className="w-32 px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-border last:border-0">
                  <td className="whitespace-nowrap px-3 py-2">
                    {formatDate(t.transaction_date)}
                    <div className="text-xs text-muted">{formatTime(t.transaction_time)}</div>
                  </td>
                  <td className="px-3 py-2">
                    <div>
                      {t.contact_name ? (
                        <span title={t.description} className="font-medium">
                          {t.contact_name}
                        </span>
                      ) : (
                        t.description
                      )}
                      {sharedIds.has(t.id) ? (
                        <button
                          type="button"
                          className={cn("ml-2 rounded-full px-2 py-0.5 text-xs font-medium", sharedStatus.get(t.id) === "SETTLED" ? "bg-primary-soft text-primary" : "bg-danger-soft text-danger")}
                          title={sharedStatus.get(t.id) === "SETTLED" ? "Everyone has paid their share" : "Not complete: someone still owes a share"}
                          onClick={() => setViewShared(sharedIds.get(t.id) ?? null)}
                        >
                          {sharedStatus.get(t.id) === "SETTLED" ? "Shared complete ✓" : "Shared · not complete"}
                        </button>
                      ) : null}
                      {(tags.get(t.id) ?? []).map((tag) => (
                        <button
                          key={tag.treatmentId}
                          type="button"
                          title={`${tag.title} · ${formatSatang(tag.amountSatang)}${tag.amountSatang < numericToSatang(t.amount) ? " (partial)" : ""}`}
                          className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium"
                          onClick={() => setViewTreatment(tag.treatmentId)}
                        >
                          {KIND_LABEL[tag.kind]}
                          {tag.amountSatang < numericToSatang(t.amount) ? " · partial" : ""}
                        </button>
                      ))}
                      {(slices.get(t.id) ?? []).map((sl) => (
                        <span key={sl.categoryId ?? "none"} className="ml-2 rounded-full bg-background px-2 py-0.5 text-xs text-muted" title="Part of this transaction in another category">
                          {sl.categoryId ? categoryLabel(categories.find((c) => c.id === sl.categoryId)?.name ?? "Category") : "Uncategorized"} {formatSatang(sl.amountSatang)}
                        </span>
                      ))}
                      {(planLinks.get(t.id) ?? []).map((l) => (
                        <button key={l.id} type="button" className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary" title="Linked monthly plan" onClick={() => setPlanDialog(t)}>
                          Plan: {plans.find((p) => p.id === l.planId)?.name ?? "plan"} · {formatMonth(Number(l.period.slice(0, 4)), Number(l.period.slice(5, 7)))}
                        </button>
                      ))}
                      {t.transaction_type === "EXPENSE" && isMonthlyRow(t) ? (
                        <button type="button" className="ml-2 inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted hover:text-foreground" onClick={() => setPlanDialog(t)}>
                          <CalendarClock className="size-3" aria-hidden /> {(planLinks.get(t.id) ?? []).length > 0 ? "Plans" : "Link plan"}
                        </button>
                      ) : null}
                      {linked.has(t.id) ? (
                        <span className="ml-2 rounded-full bg-background px-2 py-0.5 text-xs text-muted">
                          Reimbursement {formatSatang(linked.get(t.id) ?? 0)}
                        </span>
                      ) : null}
                    </div>
                    {t.transaction_type === "INCOME" && (linked.get(t.id) ?? 0) >= numericToSatang(t.amount) ? (
                      <p className="mt-1.5 text-xs text-muted">Fully linked to shared expenses, so no category is needed.</p>
                    ) : (
                      <div className="mt-1.5">
                        <CategoryChips
                          categories={categories}
                          type={t.transaction_type}
                          value={t.category_id}
                          splitIds={(slices.get(t.id) ?? []).flatMap((sl) => (sl.categoryId ? [sl.categoryId] : []))}
                          label={`Category for ${t.description}`}
                          onChange={(c) => void quickCategory(t, c)}
                        />
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted">{[...new Set([t.category_id, ...(slices.get(t.id) ?? []).map((sl) => sl.categoryId)])].map(catLabel).join(", ")}</td>
                  <td className={cn("whitespace-nowrap px-3 py-2 text-right font-medium", t.transaction_type === "INCOME" && "text-primary")}>
                    {t.transaction_type === "INCOME" ? "+" : "−"}
                    {formatSatang(numericToSatang(t.amount))}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      {t.transaction_type === "EXPENSE" ? (
                        <Button variant="ghost" aria-label={`${sharedIds.has(t.id) ? "Edit split of" : "Split"} ${t.description}`} title={sharedIds.has(t.id) ? "Edit split" : "Split expense"} onClick={() => setSplitting(t)}>
                          <Split className="size-4" aria-hidden />
                        </Button>
                      ) : (
                        <Button variant="ghost" aria-label={`Link ${t.description} as repayment`} title="Link as repayment" onClick={() => setLinking(t)}>
                          <HandCoins className="size-4" aria-hidden />
                        </Button>
                      )}
                      <Button variant="ghost" aria-label={`Split ${t.description} by category`} title="Split by category" onClick={() => setCatSplitting(t)}>
                        <Scissors className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" aria-label={`Set treatment for ${t.description}`} title="Set treatment (pass-through / transfer)" onClick={() => setTreating(t)}>
                        <ArrowLeftRight className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" aria-label={`Edit ${t.description}`} onClick={() => setEditing(t)}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" aria-label={`Delete ${t.description}`} onClick={() => setDeleting(t)}>
                        <Trash2 className="size-4 text-danger" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {total > PAGE_SIZE ? (
        <div className="mt-4 flex items-center justify-between text-sm">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {page} of {pages}
          </span>
          <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      ) : null}

      {adding ? (
        <AddDialog
          categories={categories}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      ) : null}
      {editing ? (
        <EditDialog
          transaction={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      {splitting ? (
        <SplitDialog
          transaction={splitting}
          sharedExpenseId={sharedIds.get(splitting.id) ?? null}
          onClose={() => setSplitting(null)}
          onSaved={() => {
            setSplitting(null);
            reload();
          }}
        />
      ) : null}
      {linking ? (
        <LinkIncomeDialog
          transaction={linking}
          availableSatang={numericToSatang(linking.amount) - (linked.get(linking.id) ?? 0)}
          onClose={() => setLinking(null)}
          onSaved={() => {
            setLinking(null);
            reload();
          }}
        />
      ) : null}
      {planDialog ? <PlanLinkDialog transaction={planDialog} categories={categories} onClose={() => setPlanDialog(null)} onChanged={reload} /> : null}
      {catSplitting ? (
        <SetTreatmentDialog
          mode="split"
          transaction={catSplitting}
          onClose={() => setCatSplitting(null)}
          onSaved={() => {
            setCatSplitting(null);
            reload();
          }}
        />
      ) : null}
      {treating ? (
        <SetTreatmentDialog
          transaction={treating}
          onClose={() => setTreating(null)}
          onSaved={() => {
            setTreating(null);
            reload();
          }}
        />
      ) : null}
      {viewTreatment ? <TreatmentDetailDialog treatmentId={viewTreatment} onClose={() => setViewTreatment(null)} onChanged={reload} /> : null}
      {viewShared ? <SettlementsDialog expenseId={viewShared} onClose={() => setViewShared(null)} onChanged={reload} /> : null}

      {deleting ? (
        <Dialog title="Delete transaction?" onClose={() => setDeleting(null)}>
          <p className="text-sm">
            “{deleting.description}” ({formatSatang(numericToSatang(deleting.amount))}) will be permanently deleted.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDelete}>
              Delete
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function EditDialog({
  transaction,
  categories,
  onClose,
  onSaved,
}: {
  transaction: TransactionRow;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [description, setDescription] = useState(transaction.description);
  const [type, setType] = useState<TransactionType>(transaction.transaction_type);
  const [categoryId, setCategoryId] = useState(transaction.category_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!description.trim()) {
      setError("Description is required.");
      return;
    }
    setSaving(true);
    try {
      await updateTransaction(getSupabaseBrowserClient(), transaction.id, {
        description,
        transaction_type: type,
        category_id: categoryId || null,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setSaving(false);
    }
  }

  return (
    <Dialog title="Edit transaction" onClose={onClose}>
      <div className="space-y-3">
        <div>
          <label className="text-sm font-medium" htmlFor="edit-desc">
            Description
          </label>
          <Input id="edit-desc" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div>
          <label className="text-sm font-medium" htmlFor="edit-type">
            Type
          </label>
          <Select
            id="edit-type"
            value={type}
            onChange={(e) => {
              // A category of the old type is no longer valid, so it is cleared.
              setType(e.target.value as TransactionType);
              setCategoryId("");
            }}
          >
            <option value="EXPENSE">Expense</option>
            <option value="INCOME">Income</option>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium" htmlFor="edit-cat">
            Category
          </label>
          <Select id="edit-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uncategorized</option>
            {categoriesForType(categories, type).map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c.name)}
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-muted">Date and amount come from the statement and cannot be edited.</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function AddDialog({ categories, onClose, onSaved }: { categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const now = new Date();
  const [date, setDate] = useState(`${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`);
  const [time, setTime] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<TransactionType>("EXPENSE");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const satang = parseUserAmountToSatang(amount);
    if (!description.trim() || !date || satang === null || satang <= 0) {
      setError("Enter a description, a date and an amount above zero.");
      return;
    }
    setSaving(true);
    try {
      await addManualTransaction(getSupabaseBrowserClient(), {
        date,
        time,
        description,
        type,
        amountNumber: Number(satangToDecimalString(satang)),
        categoryId: categoryId || null,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the transaction.");
      setSaving(false);
    }
  }

  return (
    <Dialog title="Add transaction" onClose={onClose}>
      <div className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex gap-2">
          <div className="flex-1">
            <label className="text-sm font-medium" htmlFor="add-date">
              Date
            </label>
            <Input id="add-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex-1">
            <label className="text-sm font-medium" htmlFor="add-time">
              Time (optional)
            </label>
            <Input id="add-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="text-sm font-medium" htmlFor="add-desc">
            Description
          </label>
          <Input id="add-desc" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <label className="text-sm font-medium" htmlFor="add-type">
              Type
            </label>
            <Select
              id="add-type"
              value={type}
              onChange={(e) => {
                setType(e.target.value as TransactionType);
                setCategoryId("");
              }}
            >
              <option value="EXPENSE">Expense</option>
              <option value="INCOME">Income</option>
            </Select>
          </div>
          <div className="flex-1">
            <label className="text-sm font-medium" htmlFor="add-amount">
              Amount
            </label>
            <Input id="add-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="text-sm font-medium" htmlFor="add-cat">
            Category (optional)
          </label>
          <Select id="add-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uncategorized</option>
            {categories
              .filter((c) => c.type === type)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryLabel(c.name)}
                </option>
              ))}
          </Select>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            Add
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
