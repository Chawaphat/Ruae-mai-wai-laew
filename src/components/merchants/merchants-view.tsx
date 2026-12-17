"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, Pencil } from "lucide-react";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listMerchantTransactions, listMerchants, setAutoCategorize, renameMerchant, setMerchantHidden, setMerchantTreatment, updateMerchantCategory } from "@/lib/db/merchants";
import { listContacts, type Contact } from "@/lib/db/shared";
import { listTreatments, type TreatmentSummary } from "@/lib/db/treatments";
import { TransactionActionsDialog } from "@/components/merchants/transaction-actions-dialog";
import { TreatmentForm } from "@/components/treatment/treatment-form";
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
  const [contactFilter, setContactFilter] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [pendingChange, setPendingChange] = useState<{ merchant: Merchant; categoryId: string | null } | null>(null);
  const [details, setDetails] = useState<Merchant | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [treatments, setTreatments] = useState<TreatmentSummary[]>([]);
  const [pendingTreatment, setPendingTreatment] = useState<{ merchant: Merchant; treatmentId: string | null } | null>(null);
  const [creatingFor, setCreatingFor] = useState<Merchant | null>(null);
  const [renaming, setRenaming] = useState<Merchant | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [autoSort, setAutoSort] = useState<"on" | "off" | null>(null);

  const load = useCallback(async () => {
    try {
      const supabase = getSupabaseBrowserClient();
      const [m, t, cs] = await Promise.all([listMerchants(supabase), listTreatments(supabase), listContacts(supabase)]);
      setMerchants(m);
      setContacts(cs);
      setTreatments(t.filter((x) => x.kind === "TRANSFER"));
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

  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = merchants.filter((m) => {
      if (m.is_hidden && !showHidden) return false;
      if (contactFilter === "none" ? m.contact_id !== null : contactFilter && m.contact_id !== contactFilter) return false;
      const contactName = m.contact_id ? (contactById.get(m.contact_id)?.name ?? "").toLowerCase() : "";
      if (q && !m.merchant_name.toLowerCase().includes(q) && !m.representative_description.toLowerCase().includes(q) && !contactName.includes(q)) return false;
      if (categoryFilter === "none") return m.category_id === null;
      if (categoryFilter) return m.category_id === categoryFilter;
      return true;
    });
    if (!autoSort) return list;
    // Array.sort is stable, so the existing order is kept within ON and within OFF.
    return [...list].sort((a, b) => (autoSort === "on" ? Number(b.auto_categorize) - Number(a.auto_categorize) : Number(a.auto_categorize) - Number(b.auto_categorize)));
  }, [merchants, search, categoryFilter, contactFilter, contactById, showHidden, autoSort]);
  const hiddenCount = merchants.filter((m) => m.is_hidden).length;

  async function toggleHidden(m: Merchant) {
    setBusyId(m.id);
    try {
      await setMerchantHidden(getSupabaseBrowserClient(), m.id, !m.is_hidden);
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the merchant.");
    } finally {
      setBusyId(null);
    }
  }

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

  async function applyTreatment(applyToExisting: boolean) {
    if (!pendingTreatment) return;
    const { merchant, treatmentId } = pendingTreatment;
    setBusyId(merchant.id);
    setPendingTreatment(null);
    try {
      const linked = await setMerchantTreatment(getSupabaseBrowserClient(), merchant.id, treatmentId, applyToExisting);
      setError(null);
      setNotice(
        !treatmentId
          ? `${merchant.merchant_name} no longer links new transactions to a treatment. Existing links were kept.`
          : applyToExisting
            ? `${merchant.merchant_name} is set as an own-account transfer. ${linked} existing transactions were linked.`
            : `${merchant.merchant_name} is set as an own-account transfer. Future imports will be linked automatically.`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the merchant.");
    } finally {
      setBusyId(null);
    }
  }

  const transferOptions = treatments.filter((t) => !t.is_cancelled);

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
        <div className="min-w-48">
          <label htmlFor="merchant-contact-filter" className="mb-1 block text-xs uppercase text-muted">
            Contact
          </label>
          <Select id="merchant-contact-filter" value={contactFilter} onChange={(e) => setContactFilter(e.target.value)}>
            <option value="">All contacts</option>
            <option value="none">No contact</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Show hidden merchants ({hiddenCount})
        </label>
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
                <th className="px-3 py-2" aria-sort={autoSort === "on" ? "descending" : autoSort === "off" ? "ascending" : "none"}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 uppercase"
                    title="Sort by ON / OFF"
                    onClick={() => setAutoSort((cur) => (cur === null ? "on" : cur === "on" ? "off" : null))}
                  >
                    Auto Categorization
                    <span aria-hidden>{autoSort === "on" ? "▼ ON first" : autoSort === "off" ? "▲ OFF first" : "↕"}</span>
                  </button>
                </th>
                <th className="px-3 py-2">Own-account transfer</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id} className={cn("border-b border-border last:border-0", m.is_hidden && "opacity-60")}>
                  <td className="px-3 py-2 align-top">
                    <div className="flex items-center gap-2 font-medium">
                      <span title={m.contact_id ? m.representative_description : undefined}>{m.contact_id ? (contactById.get(m.contact_id)?.name ?? m.merchant_name) : m.merchant_name}</span>
                      <button
                        type="button"
                        className="rounded border border-border p-1 text-foreground hover:bg-background"
                        aria-label={`Rename ${m.merchant_name}`}
                        title="Rename"
                        onClick={() => setRenaming(m)}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </button>
                      <span className={cn("rounded-full px-2 py-0.5 text-xs", m.transaction_type === "INCOME" ? "bg-primary-soft text-primary" : "bg-danger-soft text-danger")}>
                        {m.transaction_type === "INCOME" ? "Income" : "Expense"}
                      </span>
                      <button
                        type="button"
                        className="rounded border border-border p-1 text-foreground hover:bg-background disabled:opacity-50"
                        aria-label={`${m.is_hidden ? "Unhide" : "Hide"} ${m.merchant_name}`}
                        title={m.is_hidden ? "Unhide merchant" : "Hide merchant"}
                        disabled={busyId === m.id}
                        onClick={() => void toggleHidden(m)}
                      >
                        {m.is_hidden ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
                      </button>
                    </div>
                    {!m.contact_id && m.representative_description !== m.merchant_name ? <div className="text-xs text-muted">{m.representative_description}</div> : null}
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
                  <td className="min-w-52 px-3 py-2 align-top">
                    <Select
                      aria-label={`Own-account transfer for ${m.merchant_name}`}
                      value={m.treatment_id ?? ""}
                      disabled={busyId === m.id}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next === "__new") return setCreatingFor(m);
                        if ((next || null) !== m.treatment_id) setPendingTreatment({ merchant: m, treatmentId: next || null });
                      }}
                    >
                      <option value="">Not a transfer</option>
                      {transferOptions.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                      {m.treatment_id && !transferOptions.some((t) => t.id === m.treatment_id) ? <option value={m.treatment_id}>(cancelled treatment)</option> : null}
                      <option value="__new">+ New own-account transfer…</option>
                    </Select>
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
      {renaming ? (
        <RenameDialog
          merchant={renaming}
          onClose={() => setRenaming(null)}
          onSaved={() => {
            setRenaming(null);
            setNotice("Merchant renamed. Future imports with the same description will use this name.");
            void load();
          }}
        />
      ) : null}
      {creatingFor ? (
        <Dialog title="New own-account transfer" onClose={() => setCreatingFor(null)}>
          <TreatmentForm
            lockKind
            defaultKind="TRANSFER"
            defaultTitle={creatingFor.merchant_name}
            onCancel={() => setCreatingFor(null)}
            onSaved={(id) => {
              const merchant = creatingFor;
              setCreatingFor(null);
              void load().then(() => setPendingTreatment({ merchant, treatmentId: id }));
            }}
          />
        </Dialog>
      ) : null}
      {pendingTreatment ? (
        <Dialog title={`Own-account transfer for ${pendingTreatment.merchant.merchant_name}`} onClose={() => setPendingTreatment(null)}>
          <div className="space-y-4 text-sm">
            {pendingTreatment.treatmentId ? (
              <>
                <p>
                  Link every transaction of {pendingTreatment.merchant.merchant_name} ({pendingTreatment.merchant.transaction_count}) to{" "}
                  <strong>{transferOptions.find((t) => t.id === pendingTreatment.treatmentId)?.title}</strong> as an own-account transfer?
                </p>
                <p className="text-xs text-muted">
                  Linked amounts are not counted as income or spending. Transactions that already have a treatment or a split are left alone. Future
                  imports of this merchant are linked automatically.
                </p>
              </>
            ) : (
              <p>Stop linking new transactions of {pendingTreatment.merchant.merchant_name} to a treatment? Transactions already linked stay linked.</p>
            )}
            <div className="flex flex-col gap-2">
              {pendingTreatment.treatmentId ? (
                <>
                  <Button variant="secondary" onClick={() => void applyTreatment(false)}>
                    Update Merchant Only
                  </Button>
                  <Button onClick={() => void applyTreatment(true)}>Update Merchant and All Existing Transactions</Button>
                </>
              ) : (
                <Button onClick={() => void applyTreatment(false)}>Stop linking</Button>
              )}
              <Button variant="ghost" onClick={() => setPendingTreatment(null)}>
                Cancel
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
      {details ? <DetailsDialog merchant={details} category={details.category_id ? categoryById.get(details.category_id) : undefined} onClose={() => setDetails(null)} onChanged={() => void load()} /> : null}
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

function DetailsDialog({ merchant, category, onClose, onChanged }: { merchant: Merchant; category: Category | undefined; onClose: () => void; onChanged: () => void }) {
  const { categories } = useCategories();
  const [rows, setRows] = useState<TransactionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<TransactionRow | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    listMerchantTransactions(getSupabaseBrowserClient(), merchant.id)
      .then((r) => active && setRows(r))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load transactions."));
    return () => {
      active = false;
    };
  }, [merchant.id, version]);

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
              <li key={t.id}>
                <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-background" onClick={() => setSelected(t)}>
                  <span>
                    {formatDate(t.transaction_date)}
                    <span className="block text-xs text-muted">{t.category_id ? categoryLabel(names.get(t.category_id) ?? "") : "Uncategorized"}</span>
                  </span>
                  <span className="whitespace-nowrap font-medium">{formatSatang(numericToSatang(t.amount))}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {rows ? <p className="text-xs text-muted">Click a transaction to set its category, split it, or set a treatment.</p> : null}
        {rows && merchant.transaction_count > rows.length ? <p className="text-xs text-muted">Showing the latest {rows.length}.</p> : null}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      {selected ? (
        <TransactionActionsDialog
          transaction={selected}
          categories={categories}
          onClose={() => setSelected(null)}
          onChanged={() => {
            setVersion((v) => v + 1);
            onChanged();
          }}
        />
      ) : null}
    </Dialog>
  );
}

function RenameDialog({ merchant, onClose, onSaved }: { merchant: Merchant; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(merchant.merchant_name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await renameMerchant(getSupabaseBrowserClient(), merchant.id, name);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not rename the merchant.");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Rename merchant" onClose={onClose}>
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <p className="text-xs text-muted">Statement text: {merchant.representative_description}</p>
        <Input autoFocus value={name} maxLength={120} aria-label="Merchant name" onChange={(e) => setName(e.target.value)} />
        <p className="text-xs text-muted">Matching stays the same. Only the display name changes, and category and auto-categorization settings are kept.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || name.trim() === ""}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
