"use client";

import { SavingsPickDialog } from "@/components/savings/savings-pick-dialog";
import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, CalendarClock, Plus, Split, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { CategoryChips } from "@/components/categories/category-chips";
import { PeriodSelector } from "@/components/ui/period-selector";
import { useCategories } from "@/hooks/use-categories";
import { usePeriod } from "@/hooks/use-period";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { addManualTransaction, deleteTransaction, queryTransactions, updateTransaction, updateTransactionCategory, type HiddenTreatment, type SortField } from "@/lib/db/transactions";
import { TransactionToolsDialog, type ToolTab } from "@/components/transactions/transaction-tools-dialog";
import { SettlementsDialog } from "@/components/shared/settlements-dialog";
import { TreatmentDetailDialog } from "@/components/treatment/treatment-detail-dialog";
import { PlanLinkDialog } from "@/components/recurring/plan-link-dialog";
import { listPlanPayments, listRecurringPlans, type PlanPayment, type RecurringPlan } from "@/lib/db/recurring";
import { categorySlicesFor, treatmentTagsFor, type CategorySlice, type TransactionTreatmentTag } from "@/lib/db/treatments";
import { KIND_LABEL } from "@/lib/treatment/status";
import { listLinkedContacts, linkedIncomeAmounts, sharedExpenseIdsFor, sharedStatusesFor, type SharedStatus } from "@/lib/db/shared";
import { formatDate, formatMonth, formatTime, pad2 } from "@/lib/utils/date";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";
import { categoryLabel } from "@/lib/utils/category-label";
import { cn } from "@/lib/utils/cn";
import type { Category, TransactionRow, TransactionType } from "@/types";

const PAGE_SIZE = 25;

const HIDE_OPTIONS: Array<{ id: HiddenTreatment; label: string }> = [
  { id: "PASS_THROUGH", label: "Pass-through" },
  { id: "TRANSFER", label: "Own-account transfer" },
  { id: "REIMBURSEMENT", label: "Reimbursement (fully linked)" },
];

export function TransactionsView() {
  const { categories } = useCategories();
  const { year, setYear, month, setMonth, custom, setCustom, range, ready, rangeLabel } = usePeriod();
  const [type, setType] = useState<TransactionType | "">("");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [hideTreatment, setHideTreatment] = useState<HiddenTreatment[]>([]);
  const [showCategories, setShowCategories] = useState(false);
  const [contactId, setContactId] = useState("");
  const [contacts, setContacts] = useState<Array<{ id: string; name: string }>>([]);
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
  const [tools, setTools] = useState<{ row: TransactionRow; tab: ToolTab } | null>(null);
  const [viewShared, setViewShared] = useState<string | null>(null);
  const [tags, setTags] = useState<Map<string, TransactionTreatmentTag[]>>(new Map());
  const [planDialog, setPlanDialog] = useState<TransactionRow | null>(null);
  const [savingDialog, setSavingDialog] = useState<TransactionRow | null>(null);
  const [planLinks, setPlanLinks] = useState<Map<string, PlanPayment[]>>(new Map());
  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [slices, setSlices] = useState<Map<string, CategorySlice[]>>(new Map());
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
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    queryTransactions(getSupabaseBrowserClient(), {
      range,
      type: type || null,
      categoryIds,
      hideTreatments: hideTreatment,
      search,
      contactId,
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
  }, [range, ready, type, categoryIds, hideTreatment, search, contactId, sortField, ascending, page, version]);

  useEffect(() => {
    listLinkedContacts(getSupabaseBrowserClient()).then((c) => setContacts(c.filter((x) => !x.is_archived)), () => {});
  }, [version]);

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

  const filterCategories = categories.filter((c) => !type || c.type === type);

  // Amount per category for a transaction split between categories; the main category keeps the rest.
  const splitAmounts = (t: TransactionRow): Record<string, number> => {
    const parts = slices.get(t.id) ?? [];
    if (parts.length === 0) return {};
    const out: Record<string, number> = {};
    for (const sl of parts) if (sl.categoryId) out[sl.categoryId] = (out[sl.categoryId] ?? 0) + sl.amountSatang;
    if (t.category_id && (tags.get(t.id) ?? []).length === 0) out[t.category_id] = numericToSatang(t.amount) - parts.reduce((a, sl) => a + sl.amountSatang, 0);
    return out;
  };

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
      if (category?.is_saving) setSavingDialog({ ...row, category_id: next });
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
        <div className="flex w-full flex-wrap items-center gap-3">
          <PeriodSelector
            year={year}
            month={month}
            custom={custom}
            rangeLabel={rangeLabel}
            onCustomChange={(r) => {
              setCustom(r);
              setPage(1);
            }}
            onChange={(y, m) => {
              setYear(y);
              setMonth(m);
              setCustom(null);
              setPage(1);
            }}
          />
        </div>
        <div role="group" aria-label="Type" className="flex w-full gap-1.5">
          {([["", "All types"], ["INCOME", "Income"], ["EXPENSE", "Expense"]] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={type === v}
              onClick={() => {
                setType(v);
                // Categories of the other type no longer apply.
                if (v) setCategoryIds((ids) => ids.filter((id) => id === "none" || categories.find((c) => c.id === id)?.type === v));
                setPage(1);
              }}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors",
                type === v ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface text-muted hover:border-primary hover:text-foreground",
              )}
            >
              {type === v ? "✓ " : ""}
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={showCategories}
            onClick={() => setShowCategories((v) => !v)}
            className="ml-auto rounded-full border border-border bg-surface px-3 py-1 text-sm text-muted transition-colors hover:border-primary hover:text-foreground"
          >
            {showCategories ? "Hide categories" : `Categories${categoryIds.length ? ` (${categoryIds.length})` : ""}`}
          </button>
        </div>
        {showCategories ? (
        <Select
          aria-label="Category"
          className="w-full sm:w-44 lg:hidden"
          value={categoryIds[0] ?? ""}
          onChange={(e) => {
            setCategoryIds(e.target.value ? [e.target.value] : []);
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          <option value="none">Uncategorized</option>
          {filterCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryLabel(c.name)}
              {type ? "" : ` · ${c.type === "INCOME" ? "รายรับ" : "รายจ่าย"}`}
            </option>
          ))}
        </Select>
        ) : null}
        {showCategories ? (
        <div role="group" aria-label="Category filter" className="hidden w-full flex-wrap gap-1.5 lg:flex">
          {[{ id: "none", name: "Uncategorized", type: "" }, ...filterCategories].map((c) => {
            const on = categoryIds.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setCategoryIds((ids) => (ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id]));
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
                  on ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface text-muted hover:border-primary hover:text-foreground",
                )}
              >
                {on ? <span aria-hidden>✓</span> : null}
                {categoryLabel(c.name)}
                {!type && c.type ? <span className="text-[10px] opacity-60">{c.type === "INCOME" ? "รายรับ" : "รายจ่าย"}</span> : null}
              </button>
            );
          })}
          {categoryIds.length > 0 ? (
            <button type="button" className="px-2 text-xs text-muted underline" onClick={() => setCategoryIds([])}>
              Clear
            </button>
          ) : null}
        </div>
        ) : null}
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <legend className="sr-only">Hide treatments</legend>
          <label className="flex items-center gap-1.5 font-medium">
            <input
              type="checkbox"
              checked={hideTreatment.length === HIDE_OPTIONS.length}
              onChange={(e) => {
                setHideTreatment(e.target.checked ? HIDE_OPTIONS.map((o) => o.id) : []);
                setPage(1);
              }}
            />
            Hide all
          </label>
          {HIDE_OPTIONS.map((o) => (
            <label key={o.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={hideTreatment.includes(o.id)}
                onChange={(e) => {
                  setHideTreatment((h) => (e.target.checked ? [...h, o.id] : h.filter((x) => x !== o.id)));
                  setPage(1);
                }}
              />
              {o.label}
            </label>
          ))}
        </fieldset>
        <div className="flex w-full flex-wrap gap-3">
          <Select
            aria-label="Filter by contact"
            className="w-full sm:w-48"
            value={contactId}
            onChange={(e) => {
              setContactId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All contacts</option>
            <option value="none">No contact</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <div className="min-w-48 flex-1">
          <Input
            aria-label="Search descriptions"
            placeholder="Search description"
            className="w-full"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          </div>
        </div>
      </Card>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {loading && rows.length === 0 ? <Spinner /> : null}
      {!loading && rows.length === 0 && !error ? (
        <EmptyState title="No transactions found" description="Try changing the filters, or import a statement." />
      ) : null}

      {rows.length > 0 ? (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted md:hidden">
          Sort by
          {(["transaction_date", "amount"] as const).map((f) => (
            <Button key={f} variant={sortField === f ? "secondary" : "ghost"} onClick={() => toggleSort(f)}>
              {f === "amount" ? "Amount" : "Date"} {sortField === f ? <SortIcon className="inline size-3" aria-hidden /> : null}
            </Button>
          ))}
        </div>
      ) : null}

      {rows.length > 0 ? (
        <div className={cn("overflow-x-auto rounded-xl border border-border bg-surface rounded-xl border border-border bg-surface", loading && "opacity-60")}>
          <table className="block w-full text-left text-sm md:table md:min-w-[720px]">
            <thead className="hidden border-b border-border bg-background text-xs uppercase text-muted md:table-header-group">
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
            <tbody className="block md:table-row-group">
              {rows.map((t) => (
                <tr key={t.id} className="grid grid-cols-[1fr_auto] items-start gap-x-2 border-b border-border p-3 last:border-0 md:table-row md:p-0">
                  <td className="order-1 whitespace-nowrap md:table-cell md:px-3 md:py-2">
                    {formatDate(t.transaction_date)}
                    <div className="text-xs text-muted">{formatTime(t.transaction_time)}</div>
                  </td>
                  <td className="order-3 col-span-2 mt-1 md:table-cell md:px-3 md:py-2">
                    <div>
                      {t.contact_name || t.merchant_name ? (
                        <span title={t.description} className="font-medium">
                          {t.contact_name ?? t.merchant_name}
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
                      {(tags.get(t.id) ?? []).map((tag) => tag.isSavings ? (
                        <span key={tag.treatmentId} className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary" title={`${tag.title} · ${formatSatang(tag.amountSatang)}`}>
                          Savings
                        </span>
                      ) : (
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
                    {t.note ? <p className="text-xs text-muted">Note: {t.note}</p> : null}
                    {t.transaction_type === "INCOME" && (linked.get(t.id) ?? 0) >= numericToSatang(t.amount) ? (
                      <p className="mt-1.5 text-xs text-muted">Fully linked to shared expenses, so no category is needed.</p>
                    ) : (
                      <div className="mt-1.5">
                        <CategoryChips
                          categories={categories}
                          type={t.transaction_type}
                          value={t.category_id}
                          splitIds={(slices.get(t.id) ?? []).flatMap((sl) => (sl.categoryId ? [sl.categoryId] : []))}
                          amounts={splitAmounts(t)}
                          label={`Category for ${t.description}`}
                          onChange={(c) => void quickCategory(t, c)}
                        />
                      </div>
                    )}
                  </td>
                  <td className="hidden px-3 py-2 text-muted md:table-cell">{[...new Set([t.category_id, ...(slices.get(t.id) ?? []).map((sl) => sl.categoryId)])].map(catLabel).join(", ")}</td>
                  <td className={cn("order-2 whitespace-nowrap text-right font-medium md:table-cell md:px-3 md:py-2", t.transaction_type === "INCOME" && "text-primary")}>
                    {t.transaction_type === "INCOME" ? "+" : "−"}
                    {formatSatang(numericToSatang(t.amount))}
                  </td>
                  <td className="order-4 col-span-2 mt-1 border-t border-border pt-1 md:table-cell md:border-0 md:px-3 md:py-2 md:pt-2">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" aria-label={`Split or treat ${t.description}`} title="Split expense, split category, treatment" onClick={() => setTools({ row: t, tab: t.transaction_type === "EXPENSE" ? "split" : "category" })}>
                        <Split className="size-4" aria-hidden />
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
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}

      {tools ? (
        <TransactionToolsDialog
          transaction={tools.row}
          initialTab={tools.tab}
          sharedExpenseId={sharedIds.get(tools.row.id) ?? null}
          linkedSatang={linked.get(tools.row.id) ?? 0}
          onClose={() => setTools(null)}
          onSaved={(result) => {
            const row = tools.row;
            setTools(null);
            reload();
            if (result?.monthly) setPlanDialog({ ...row, category_id: result.baseCategoryId });
          }}
        />
      ) : null}
      {planDialog ? <PlanLinkDialog transaction={planDialog} categories={categories} onClose={() => setPlanDialog(null)} onChanged={reload} /> : null}
      {savingDialog ? (
        <SavingsPickDialog
          transaction={savingDialog}
          onClose={() => setSavingDialog(null)}
          onSaved={() => {
            setSavingDialog(null);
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
  onClose,
  onSaved,
}: {
  transaction: TransactionRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [description, setDescription] = useState(transaction.description);
  const [type, setType] = useState<TransactionType>(transaction.transaction_type);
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
        // A category of the old type is no longer valid, so it is cleared when the type changes.
        category_id: type !== transaction.transaction_type ? null : transaction.category_id,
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
              setType(e.target.value as TransactionType);
            }}
          >
            <option value="EXPENSE">Expense</option>
            <option value="INCOME">Income</option>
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
