"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/transactions/transactions-view";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listMerchantTransactions, listMerchants, setAutoCategorize, updateMerchantCategory } from "@/lib/db/merchants";
import { categoriesForType } from "@/lib/utils/bulk-categorize";
import { categoryLabel } from "@/lib/utils/category-label";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import type { Category, Merchant, TransactionRow } from "@/types";

export function MerchantsView() {
  const { categories, error: categoriesError } = useCategories();
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [pendingChange, setPendingChange] = useState<{ merchant: Merchant; categoryId: string | null } | null>(null);
  const [details, setDetails] = useState<Merchant | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMerchants(await listMerchants(getSupabaseBrowserClient()));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load merchants.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchants.filter((m) => {
      if (q && !m.merchant_name.toLowerCase().includes(q) && !m.representative_description.toLowerCase().includes(q)) return false;
      if (categoryFilter === "none") return m.category_id === null;
      if (categoryFilter) return m.category_id === categoryFilter;
      return true;
    });
  }, [merchants, search, categoryFilter]);

  async function toggleAuto(m: Merchant, enabled: boolean) {
    setBusyId(m.id);
    setNotice(null);
    try {
      await setAutoCategorize(getSupabaseBrowserClient(), m.id, enabled);
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update Auto Categorization.");
    } finally {
      setBusyId(null);
    }
  }

  async function applyCategory(applyToTransactions: boolean) {
    if (!pendingChange) return;
    const { merchant, categoryId } = pendingChange;
    setBusyId(merchant.id);
    setPendingChange(null);
    try {
      const updated = await updateMerchantCategory(getSupabaseBrowserClient(), merchant.id, categoryId, applyToTransactions);
      setError(null);
      setNotice(
        applyToTransactions
          ? `Updated ${merchant.merchant_name} and ${updated} existing transactions.`
          : `Updated ${merchant.merchant_name}. Existing transactions were not changed.`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the merchant.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Merchants"
        description="Descriptions that appear on at least 2 transactions. Turn on Auto Categorization to categorize new imports for a merchant automatically."
      />
      {error || categoriesError ? <Alert tone="danger">{error ?? categoriesError}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <Card className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <label htmlFor="merchant-search" className="mb-1 block text-xs uppercase text-muted">
            Search
          </label>
          <Input id="merchant-search" placeholder="Search merchants" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="min-w-48">
          <label htmlFor="merchant-category-filter" className="mb-1 block text-xs uppercase text-muted">
            Category
          </label>
          <Select id="merchant-category-filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All categories</option>
            <option value="none">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c.name)} · {c.type === "INCOME" ? "Income" : "Expense"}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {loading ? (
        <Card>
          <Spinner label="Loading merchants" />
        </Card>
      ) : merchants.length === 0 ? (
        <EmptyState title="No merchants yet" description="A merchant appears here once the same description shows up on at least 2 transactions." />
      ) : visible.length === 0 ? (
        <EmptyState title="No merchants match" description="Try a different search or category." />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Merchant</th>
                <th className="px-3 py-2 text-right">Transactions</th>
                <th className="px-3 py-2">Last</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Auto Categorization</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-2 align-top">
                    <div className="flex items-center gap-2 font-medium">
                      {m.merchant_name}
                      <span className={cn("rounded-full px-2 py-0.5 text-xs", m.transaction_type === "INCOME" ? "bg-primary-soft text-primary" : "bg-danger-soft text-danger")}>
                        {m.transaction_type === "INCOME" ? "Income" : "Expense"}
                      </span>
                    </div>
                    {m.representative_description !== m.merchant_name ? <div className="text-xs text-muted">{m.representative_description}</div> : null}
                  </td>
                  <td className="px-3 py-2 text-right align-top">{m.transaction_count}</td>
                  <td className="whitespace-nowrap px-3 py-2 align-top">{m.last_transaction_date ? formatDate(m.last_transaction_date) : "—"}</td>
                  <td className="min-w-52 px-3 py-2 align-top">
                    <Select
                      aria-label={`Category for ${m.merchant_name}`}
                      value={m.category_id ?? ""}
                      disabled={busyId === m.id}
                      onChange={(e) => {
                        const next = e.target.value || null;
                        if (next !== m.category_id) setPendingChange({ merchant: m, categoryId: next });
                      }}
                    >
                      <option value="">No category</option>
                      {categoriesForType(categories, m.transaction_type).map((c) => (
                        <option key={c.id} value={c.id}>
                          {categoryLabel(c.name)}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-3 py-2 align-top">
                    <label className={cn("inline-flex items-center gap-2", !m.category_id && "text-muted")}>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`Auto Categorization for ${m.merchant_name}`}
                        checked={m.auto_categorize}
                        disabled={!m.category_id || busyId === m.id}
                        onChange={(e) => void toggleAuto(m, e.target.checked)}
                      />
                      {m.auto_categorize ? "ON" : "OFF"}
                    </label>
                    {!m.category_id ? <div className="text-xs text-muted">Choose a category first</div> : null}
                  </td>
                  <td className="px-3 py-2 text-right align-top">
                    <Button variant="secondary" onClick={() => setDetails(m)}>
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {pendingChange ? (
        <ChangeCategoryDialog
          merchant={pendingChange.merchant}
          category={pendingChange.categoryId ? categoryById.get(pendingChange.categoryId) : undefined}
          onApply={applyCategory}
          onClose={() => setPendingChange(null)}
        />
      ) : null}
      {details ? <DetailsDialog merchant={details} category={details.category_id ? categoryById.get(details.category_id) : undefined} onClose={() => setDetails(null)} /> : null}
    </div>
  );
}

function ChangeCategoryDialog({
  merchant,
  category,
  onApply,
  onClose,
}: {
  merchant: Merchant;
  category: Category | undefined;
  onApply: (applyToTransactions: boolean) => void;
  onClose: () => void;
}) {
  const target = category ? categoryLabel(category.name) : "No category";
  return (
    <Dialog title={`Change category for ${merchant.merchant_name}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">
          Would you like to apply <strong>{target}</strong> to all existing transactions from {merchant.merchant_name} ({merchant.transaction_count})?
        </p>
        {merchant.auto_categorize && !category ? (
          <p className="text-xs text-muted">Removing the category also turns Auto Categorization OFF.</p>
        ) : null}
        <div className="flex flex-col gap-2">
          <Button variant="secondary" onClick={() => onApply(false)}>
            Update Merchant Only
          </Button>
          <Button onClick={() => onApply(true)}>Update Merchant and All Existing Transactions</Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function DetailsDialog({ merchant, category, onClose }: { merchant: Merchant; category: Category | undefined; onClose: () => void }) {
  const { categories } = useCategories();
  const [rows, setRows] = useState<TransactionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listMerchantTransactions(getSupabaseBrowserClient(), merchant.id)
      .then((r) => active && setRows(r))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load transactions."));
    return () => {
      active = false;
    };
  }, [merchant.id]);

  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  return (
    <Dialog title={merchant.merchant_name} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <dl className="grid grid-cols-2 gap-2">
          <dt className="text-muted">Description</dt>
          <dd className="break-words">{merchant.representative_description}</dd>
          <dt className="text-muted">Transactions</dt>
          <dd>{merchant.transaction_count}</dd>
          <dt className="text-muted">Category</dt>
          <dd>{category ? categoryLabel(category.name) : "None"}</dd>
          <dt className="text-muted">Auto Categorization</dt>
          <dd>{merchant.auto_categorize ? "ON" : "OFF"}</dd>
        </dl>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {rows === null && !error ? <Spinner label="Loading transactions" /> : null}
        {rows ? (
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {rows.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  {formatDate(t.transaction_date)}
                  <span className="block text-xs text-muted">{t.category_id ? categoryLabel(names.get(t.category_id) ?? "") : "Uncategorized"}</span>
                </span>
                <span className="whitespace-nowrap font-medium">{formatSatang(numericToSatang(t.amount))}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {rows && merchant.transaction_count > rows.length ? <p className="text-xs text-muted">Showing the latest {rows.length}.</p> : null}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
