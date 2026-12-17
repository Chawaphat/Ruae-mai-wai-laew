"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Field, Input, PageHeader, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  createSavingsAccount,
  deleteSavingsBalance,
  listSavingsAccounts,
  listSavingsBalances,
  saveSavingsBalance,
  updateSavingsAccount,
  type SavingsAccount,
  type SavingsBalance,
} from "@/lib/db/savings";
import { formatDate, isValidIsoDate } from "@/lib/utils/date";
import { formatSatang, parseUserAmountToSatang } from "@/lib/utils/money";

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function SavingsView() {
  const [accounts, setAccounts] = useState<SavingsAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState<SavingsAccount | null>(null);
  const [editing, setEditing] = useState<SavingsAccount | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      setAccounts(await listSavingsAccounts(getSupabaseBrowserClient()));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load savings accounts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const visible = accounts.filter((a) => showArchived || !a.is_archived);
  const total = accounts.filter((a) => !a.is_archived).reduce((sum, a) => sum + a.estimatedSatang, 0);

  async function toggleArchive(a: SavingsAccount) {
    try {
      await updateSavingsAccount(getSupabaseBrowserClient(), a.id, { is_archived: !a.is_archived });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the account.");
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Savings"
        description="Money you move to your own savings accounts. It is not counted as spending in Cash flow."
        action={<Button onClick={() => setEditing("new")}>Add account</Button>}
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Alert>
        To track an account: on the Merchants page set the merchant (e.g. the transfer to that account) to an Own-account transfer, and choose the
        savings account in that transfer. The balance is an estimate from your transfers; record the real balance now and then to correct it (interest
        and fees are not tracked).
      </Alert>
      {loading ? (
        <Spinner />
      ) : (
        <>
          <Card className="p-4">
            <div className="text-sm text-muted">Estimated total savings</div>
            <div className="text-2xl font-semibold">{formatSatang(total)}</div>
          </Card>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived accounts
          </label>
          {visible.length === 0 ? (
            <EmptyState title="No savings accounts" description="Add an account to start tracking your savings." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {visible.map((a) => (
                <Card key={a.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">
                        {a.name}
                        {a.is_archived ? <span className="ml-2 text-xs text-muted">(archived)</span> : null}
                      </div>
                      {a.note ? <div className="text-xs text-muted">{a.note}</div> : null}
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-muted">Estimated balance</div>
                      <div className="text-xl font-semibold">{formatSatang(a.estimatedSatang)}</div>
                    </div>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-muted">Moved in</dt>
                      <dd className="font-medium">{formatSatang(a.depositedSatang)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Moved out</dt>
                      <dd className="font-medium">{formatSatang(a.withdrawnSatang)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Last recorded</dt>
                      <dd className="font-medium">
                        {a.snapshotSatang === null ? "—" : `${formatSatang(a.snapshotSatang)} (${formatDate(a.snapshotDate as string)})`}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="secondary" onClick={() => void toggleArchive(a)}>
                      {a.is_archived ? "Restore" : "Archive"}
                    </Button>
                    <Button variant="secondary" onClick={() => setEditing(a)}>
                      Edit
                    </Button>
                    <Button onClick={() => setRecording(a)}>Record balance</Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
      {recording ? <BalanceDialog account={recording} onClose={() => setRecording(null)} onChanged={() => void load()} /> : null}
      {editing ? (
        <AccountDialog
          account={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function AccountDialog({ account, onClose, onSaved }: { account: SavingsAccount | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(account?.name ?? "");
  const [note, setNote] = useState(account?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (account) await updateSavingsAccount(supabase, account.id, { name, note: note.trim() || null });
      else await createSavingsAccount(supabase, name, note);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the account.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={account ? "Edit account" : "Add savings account"} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Name" htmlFor="sa-name">
          <Input id="sa-name" value={name} maxLength={80} placeholder="e.g. KBank savings" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Note (optional)" htmlFor="sa-note">
          <Input id="sa-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || name.trim() === ""}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function BalanceDialog({ account, onClose, onChanged }: { account: SavingsAccount; onClose: () => void; onChanged: () => void }) {
  const [asOf, setAsOf] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [rows, setRows] = useState<SavingsBalance[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setRows(await listSavingsBalances(getSupabaseBrowserClient(), account.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load balances.");
    }
  }, [account.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const satang = amount.trim() ? parseUserAmountToSatang(amount) : null;
  const invalid = satang === null || satang < 0 || !isValidIsoDate(asOf);

  async function save() {
    if (invalid || satang === null) return;
    setBusy(true);
    try {
      await saveSavingsBalance(getSupabaseBrowserClient(), account.id, asOf, satang);
      setAmount("");
      setError(null);
      await refresh();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the balance.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await deleteSavingsBalance(getSupabaseBrowserClient(), id);
      await refresh();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the balance.");
    }
  }

  return (
    <Dialog title={`Balance of ${account.name}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <p className="text-xs text-muted">Enter the real balance on a date. Transfers after that date are added on top. Saving the same date replaces it.</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Date" htmlFor="sb-date">
            <Input id="sb-date" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </Field>
          <Field label="Balance" htmlFor="sb-amount">
            <Input id="sb-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={busy || invalid}>
            Save balance
          </Button>
        </div>
        {rows === null ? (
          <Spinner />
        ) : rows.length ? (
          <ul className="divide-y divide-border rounded-md border border-border">
            {rows.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>{formatDate(b.as_of)}</span>
                <span className="font-medium">{formatSatang(b.balanceSatang)}</span>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => void remove(b.id)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
