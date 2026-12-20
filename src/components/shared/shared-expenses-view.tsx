"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Receipt } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Spinner,
} from "@/components/ui";
import { StatusBadge } from "./status-badge";
import { SettlementsDialog } from "./settlements-dialog";
import { SplitDialog } from "./split-dialog";
import { PickExpenseDialog } from "./pick-expense-dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  listContacts,
  listSharedSummaries,
  type Contact,
  type SharedExpenseSummary,
  type SharedStatus,
} from "@/lib/db/shared";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

export function SharedExpensesView() {
  const [rows, setRows] = useState<SharedExpenseSummary[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [byContact, setByContact] = useState<Map<string, Set<string>>>(
    new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<SharedStatus | "">("");
  const [hideSettled, setHideSettled] = useState(false);
  const [contactId, setContactId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [month, setMonth] = useState("");
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState<TransactionRow | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    expense: SharedExpenseSummary;
    transaction: TransactionRow;
  } | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    try {
      const [summaries, cs, splits] = await Promise.all([
        listSharedSummaries(supabase),
        listContacts(supabase),
        supabase
          .from("expense_split_balances")
          .select("contact_id, shared_expense_id")
          .not("contact_id", "is", null)
          .limit(1000),
      ]);
      if (splits.error) throw new Error("Could not load participants.");
      const map = new Map<string, Set<string>>();
      for (const s of splits.data) {
        const set = map.get(s.contact_id as string) ?? new Set<string>();
        set.add(s.shared_expense_id as string);
        map.set(s.contact_id as string, set);
      }
      setRows(summaries);
      setContacts(cs);
      setByContact(map);
      setError(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load shared expenses.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const inContact = contactId ? byContact.get(contactId) : null;
    return rows.filter(
      (r) =>
        (!q || r.title.toLowerCase().includes(q)) &&
        (!status || r.status === status) &&
        (!hideSettled || r.status !== "SETTLED") &&
        (!from || r.expense_date >= from) &&
        (!to || r.expense_date <= to) &&
        (!inContact || inContact.has(r.id)),
    );
  }, [rows, search, status, hideSettled, contactId, from, to, byContact]);

  async function openEdit(expense: SharedExpenseSummary) {
    const { data, error: e } = await getSupabaseBrowserClient()
      .from("transactions")
      .select("*")
      .eq("id", expense.transaction_id)
      .single();
    if (e) {
      setError("Could not load the original transaction.");
      return;
    }
    setEditing({ expense, transaction: data as TransactionRow });
  }

  return (
    <>
      <PageHeader
        title="Shared expenses"
        description="Expenses you paid that other people owe you part of."
        action={
          <Button onClick={() => setPicking(true)}>New shared expense</Button>
        }
      />
      <Card className="mb-4 flex flex-wrap items-end gap-3">
        <Input
          aria-label="Search title"
          placeholder="Search title"
          className="w-48"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          aria-label="Status"
          className="w-44"
          value={status}
          onChange={(e) => setStatus(e.target.value as SharedStatus | "")}
        >
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="PARTIAL">Partially settled</option>
          <option value="SETTLED">Settled</option>
        </Select>
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input type="checkbox" checked={hideSettled} onChange={(e) => setHideSettled(e.target.checked)} />
          Hide settled
        </label>
        <Select
          aria-label="Contact"
          className="w-44"
          value={contactId}
          onChange={(e) => setContactId(e.target.value)}
        >
          <option value="">All contacts</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <label className="text-sm">
          <span className="mr-1 text-muted">Month</span>
          <Input
            type="month"
            aria-label="Month"
            className="inline-block w-40"
            value={month}
            onChange={(e) => {
              const v = e.target.value;
              setMonth(v);
              if (!v) {
                setFrom("");
                setTo("");
                return;
              }
              const [y, m] = v.split("-").map(Number);
              const last = new Date(y, m, 0).getDate();
              setFrom(`${v}-01`);
              setTo(`${v}-${String(last).padStart(2, "0")}`);
            }}
          />
        </label>
        <label className="text-sm">
          <span className="mr-1 text-muted">From</span>
          <Input
            type="date"
            className="inline-block w-40"
            value={from}
            onChange={(e) => {
              setMonth("");
              setFrom(e.target.value);
            }}
          />
        </label>
        <label className="text-sm">
          <span className="mr-1 text-muted">To</span>
          <Input
            type="date"
            className="inline-block w-40"
            value={to}
            onChange={(e) => {
              setMonth("");
              setTo(e.target.value);
            }}
          />
        </label>
      </Card>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {loading ? <Spinner /> : null}
      {!loading && visible.length === 0 ? (
        <EmptyState
          title="No shared expenses"
          description="Use “New shared expense” above, or “Split” on an expense in Transactions."
        />
      ) : null}
      {visible.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-border bg-background text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Title</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">My share</th>
                <th className="px-3 py-2 text-right">Repaid</th>
                <th className="px-3 py-2 text-right">Outstanding</th>
                <th className="px-3 py-2 text-right">People</th>
                <th className="px-3 py-2">Status</th>
                <th className="w-24 px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="whitespace-nowrap px-3 py-2">
                    {formatDate(r.expense_date)}
                  </td>
                  <td className="px-3 py-2">{r.title}</td>
                  <td className="px-3 py-2 text-right">
                    {formatSatang(numericToSatang(r.total_amount))}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatSatang(numericToSatang(r.personal_share))}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatSatang(numericToSatang(r.repaid_total))}
                  </td>
                  <td className="px-3 py-2 text-right font-medium">
                    {formatSatang(numericToSatang(r.outstanding))}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.participant_count}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        aria-label={`Details and repayments for ${r.title}`}
                        onClick={() => setDetail(r.id)}
                      >
                        <Receipt className="size-4" aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={`Edit split for ${r.title}`}
                        onClick={() => void openEdit(r)}
                      >
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {picking ? (
        <PickExpenseDialog
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setPicking(false);
            setCreating(t);
          }}
        />
      ) : null}
      {creating ? (
        <SplitDialog
          transaction={creating}
          sharedExpenseId={null}
          onClose={() => setCreating(null)}
          onSaved={() => {
            setCreating(null);
            void load();
          }}
        />
      ) : null}
      {detail ? (
        <SettlementsDialog
          expenseId={detail}
          onClose={() => setDetail(null)}
          onChanged={() => void load()}
        />
      ) : null}
      {editing ? (
        <SplitDialog
          transaction={editing.transaction}
          sharedExpenseId={editing.expense.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </>
  );
}
