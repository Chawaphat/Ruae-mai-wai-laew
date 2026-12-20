"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Field, Input, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { RemainderDialog } from "./remainder-dialog";
import { addSettlement, listOpenSplits, type OpenSplit } from "@/lib/db/shared";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

/** Marks (part of) an incoming transaction as a repayment of someone's share. */
export function LinkIncomeDialog({
  transaction,
  availableSatang,
  onClose,
  onSaved,
}: {
  transaction: TransactionRow;
  availableSatang: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [splits, setSplits] = useState<OpenSplit[] | null>(null);
  const [splitId, setSplitId] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leftSatang, setLeftSatang] = useState(0);

  useEffect(() => {
    listOpenSplits(getSupabaseBrowserClient())
      .then(setSplits)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load open balances."));
  }, []);

  const chosen = splits?.find((s) => s.split_id === splitId);
  const remaining = chosen ? numericToSatang(chosen.remaining_amount) : 0;
  const parsed = parseUserAmountToSatang(amount);
  const amountError = !chosen
    ? null
    : parsed === null || parsed <= 0
      ? "Enter a valid amount."
      : parsed > availableSatang
        ? `Only ${formatSatang(availableSatang)} of this transaction is unallocated.`
        : parsed > remaining
          ? `${chosen.participant_name_snapshot} only owes ${formatSatang(remaining)}.`
          : null;

  async function save() {
    if (!chosen || parsed === null) return;
    setBusy(true);
    try {
      await addSettlement(getSupabaseBrowserClient(), {
        splitId: chosen.split_id,
        amountSatang: parsed,
        settledOn: transaction.transaction_date,
        note: "",
        transactionId: transaction.id,
      });
      if (availableSatang - parsed > 0) {
        setLeftSatang(availableSatang - parsed);
        setBusy(false);
      } else {
        onSaved();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not link the transaction.");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Link as repayment" onClose={leftSatang > 0 ? onSaved : onClose}>
      {leftSatang > 0 ? <RemainderDialog transactionId={transaction.id} remainingSatang={leftSatang} onDone={onSaved} /> : null}
      <div className="space-y-3 text-sm">
        <p>
          {transaction.description} · {formatDate(transaction.transaction_date)} · <strong>{formatSatang(availableSatang)}</strong> unallocated
        </p>
        <p className="text-muted">A linked amount counts as a reimbursement, not as income.</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!splits && !error ? <Spinner /> : null}
        {splits && splits.length === 0 ? <p className="text-muted">Nobody owes you anything right now.</p> : null}
        {splits && splits.length > 0 ? (
          <>
            <Field label="Who is this repayment from?" htmlFor="li-split">
              <Select
                id="li-split"
                value={splitId}
                onChange={(e) => {
                  setSplitId(e.target.value);
                  const s = splits.find((x) => x.split_id === e.target.value);
                  if (s) setAmount(satangToDecimalString(Math.min(availableSatang, numericToSatang(s.remaining_amount))));
                }}
              >
                <option value="">Choose…</option>
                {splits.map((s) => (
                  <option key={s.split_id} value={s.split_id}>
                    {s.participant_name_snapshot} · {s.title} · owes {formatSatang(numericToSatang(s.remaining_amount))}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Amount to allocate" htmlFor="li-amount" error={amountError ?? undefined}>
              <Input id="li-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
          </>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !chosen || amountError !== null} onClick={() => void save()}>
            Link
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
