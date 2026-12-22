"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { assignTransactionToSavings, listSavingsAccounts, type SavingsAccount } from "@/lib/db/savings";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

/** Asks which savings account a transaction in a savings category belongs to. */
export function SavingsPickDialog({ transaction, onClose, onSaved }: { transaction: TransactionRow; onClose: () => void; onSaved: () => void }) {
  const [accounts, setAccounts] = useState<SavingsAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const income = transaction.transaction_type === "INCOME";

  useEffect(() => {
    listSavingsAccounts(getSupabaseBrowserClient())
      .then((a) => setAccounts(a.filter((x) => !x.is_archived)))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load savings accounts."));
  }, []);

  async function pick(account: SavingsAccount) {
    setBusy(true);
    setError(null);
    try {
      await assignTransactionToSavings(getSupabaseBrowserClient(), transaction.id, numericToSatang(transaction.amount), account.id);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  return (
    <Dialog title={income ? "Withdrawn from which savings account?" : "Saved into which savings account?"} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>
          {transaction.description} · <strong>{formatSatang(numericToSatang(transaction.amount))}</strong>
        </p>
        <p className="text-muted">It is recorded as {income ? "a withdrawal from" : "a deposit to"} the account, so it does not count as {income ? "income" : "spending"}. You can see it under Savings on the Dashboard.</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!accounts && !error ? <Spinner /> : null}
        {accounts?.length === 0 ? <p className="text-muted">No savings accounts yet. Create one on the Savings page first.</p> : null}
        <ul className="space-y-2">
          {accounts?.map((a) => (
            <li key={a.id}>
              <button type="button" disabled={busy} onClick={() => void pick(a)} className="flex w-full items-center justify-between rounded-xl border border-border px-3 py-2 text-left hover:border-primary disabled:opacity-50">
                <span className="font-medium">{a.name}</span>
                <span className="text-muted">{formatSatang(a.estimatedSatang)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Not now
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
