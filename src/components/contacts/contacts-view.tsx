"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, History, Pencil } from "lucide-react";
import { Alert, Button, Card, EmptyState, Field, Input, PageHeader, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { SettlementsDialog } from "@/components/shared/settlements-dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  createContact,
  listContactBalances,
  listContacts,
  updateContact,
  type Contact,
  type ContactBalance,
  type SharedStatus,
} from "@/lib/db/shared";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";

interface HistoryRow {
  split_id: string;
  shared_expense_id: string;
  title: string;
  expense_date: string;
  share: number;
  paid: number;
  remaining: number;
  status: SharedStatus;
}

export function ContactsView() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [balances, setBalances] = useState<Map<string, ContactBalance>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [history, setHistory] = useState<Contact | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    try {
      const [c, b] = await Promise.all([listContacts(supabase), listContactBalances(supabase)]);
      setContacts(c);
      setBalances(b);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load contacts.");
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
    return contacts.filter((c) => (showArchived || !c.is_archived) && (!q || c.name.toLowerCase().includes(q)));
  }, [contacts, search, showArchived]);

  async function toggleArchive(c: Contact) {
    try {
      await updateContact(getSupabaseBrowserClient(), c.id, { is_archived: !c.is_archived });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the contact.");
    }
  }

  return (
    <>
      <PageHeader
        title="Contacts"
        description="People you share expenses with. Archiving keeps their history."
        action={<Button onClick={() => setEditing("new")}>Add contact</Button>}
      />
      <Card className="mb-4 flex flex-wrap items-center gap-3">
        <Input aria-label="Search contacts" placeholder="Search name" className="w-56" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </Card>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {loading ? <Spinner /> : null}
      {!loading && visible.length === 0 ? <EmptyState title="No contacts" description="Add someone to start splitting expenses." /> : null}
      {visible.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-border bg-background text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2 text-right">Outstanding</th>
                <th className="px-3 py-2">Status</th>
                <th className="w-32 px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const b = balances.get(c.id);
                const outstanding = b ? numericToSatang(b.outstanding) : 0;
                return (
                  <tr key={c.id} className={cn("border-b border-border last:border-0", c.is_archived && "opacity-60")}>
                    <td className="px-3 py-2">
                      <div className="font-medium">
                        {c.name}
                        {c.is_archived ? <span className="ml-2 text-xs text-muted">(archived)</span> : null}
                      </div>
                      {c.note ? <div className="text-xs text-muted">{c.note}</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right font-medium">{formatSatang(outstanding)}</td>
                    <td className="px-3 py-2">
                      <span className={cn("text-xs font-medium", outstanding > 0 ? "text-danger" : "text-primary")}>
                        {!b ? "No shared expenses" : outstanding > 0 ? "Unpaid" : "Settled"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        <Button variant="ghost" aria-label={`History for ${c.name}`} onClick={() => setHistory(c)}>
                          <History className="size-4" aria-hidden />
                        </Button>
                        <Button variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                          <Pencil className="size-4" aria-hidden />
                        </Button>
                        <Button variant="ghost" aria-label={`${c.is_archived ? "Restore" : "Archive"} ${c.name}`} onClick={() => void toggleArchive(c)}>
                          {c.is_archived ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {editing ? (
        <ContactDialog
          contact={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
      {history ? <HistoryDialog contact={history} onClose={() => setHistory(null)} onChanged={() => void load()} /> : null}
    </>
  );
}

function ContactDialog({ contact, onClose, onSaved }: { contact: Contact | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(contact?.name ?? "");
  const [note, setNote] = useState(contact?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabaseBrowserClient();
      if (contact) await updateContact(supabase, contact.id, { name, note: note.trim() || null });
      else await createContact(supabase, name, note);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the contact.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={contact ? "Edit contact" : "Add contact"} onClose={onClose}>
      <div className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Name" htmlFor="contact-name">
          <Input id="contact-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Note (optional)" htmlFor="contact-note">
          <Input id="contact-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !name.trim()} onClick={() => void save()}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function HistoryDialog({ contact, onClose, onChanged }: { contact: Contact; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    try {
      const { data: splits, error: e1 } = await supabase
        .from("expense_split_balances")
        .select("split_id, shared_expense_id, share_amount, paid_amount, remaining_amount")
        .eq("contact_id", contact.id);
      if (e1) throw new Error("Could not load history.");
      const ids = splits.map((s) => s.shared_expense_id as string);
      const { data: exp, error: e2 } = ids.length
        ? await supabase.from("shared_expenses").select("id, title, expense_date").in("id", ids)
        : { data: [], error: null };
      if (e2) throw new Error("Could not load history.");
      const byId = new Map(exp.map((x) => [x.id, x]));
      setRows(
        splits
          .map((s): HistoryRow => {
            const remaining = numericToSatang(s.remaining_amount as number);
            const paid = numericToSatang(s.paid_amount as number);
            return {
              split_id: s.split_id as string,
              shared_expense_id: s.shared_expense_id as string,
              title: byId.get(s.shared_expense_id as string)?.title ?? "",
              expense_date: byId.get(s.shared_expense_id as string)?.expense_date ?? "",
              share: numericToSatang(s.share_amount as number),
              paid,
              remaining,
              status: remaining === 0 ? "SETTLED" : paid > 0 ? "PARTIAL" : "PENDING",
            };
          })
          .sort((a, b) => b.expense_date.localeCompare(a.expense_date)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load history.");
    }
  }, [contact.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <Dialog title={`${contact.name} — shared expenses`} onClose={onClose} wide>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!rows && !error ? <Spinner /> : null}
      {rows && rows.length === 0 ? <p className="text-sm text-muted">No shared expenses with this contact yet.</p> : null}
      {rows && rows.length > 0 ? (
        <ul className="divide-y divide-border text-sm">
          {rows.map((r) => (
            <li key={r.split_id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="w-24 text-muted">{formatDate(r.expense_date)}</span>
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="w-24 text-right">{formatSatang(r.share)}</span>
              <span className="w-28 text-right text-muted">owes {formatSatang(r.remaining)}</span>
              <StatusBadge status={r.status} />
              <Button variant="ghost" onClick={() => setOpen(r.shared_expense_id)}>
                Open
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {open ? (
        <SettlementsDialog
          expenseId={open}
          onClose={() => setOpen(null)}
          onChanged={() => {
            void load();
            onChanged();
          }}
        />
      ) : null}
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}
