"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Field, Input, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "./status-badge";
import { RemainderDialog } from "./remainder-dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  addSettlement,
  contactMerchantIds,
  deleteSettlement,
  getSharedExpense,
  linkSettlement,
  unallocatedIncome,
  listLinkableIncome,
  type LinkableIncome,
  type Settlement,
  type SharedExpenseSummary,
  type SplitBalance,
} from "@/lib/db/shared";
import { formatDate, pad2 } from "@/lib/utils/date";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

type Form =
  | { kind: "manual"; split: SplitBalance }
  | { kind: "bank"; split: SplitBalance }
  | { kind: "linkExisting"; split: SplitBalance; settlement: Settlement };

export function SettlementsDialog({ expenseId, onClose, onChanged }: { expenseId: string; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ summary: SharedExpenseSummary; splits: SplitBalance[]; settlements: Settlement[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [remainder, setRemainder] = useState<{ transactionId: string; satang: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getSharedExpense(getSupabaseBrowserClient(), expenseId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the shared expense.");
    }
  }, [expenseId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function changed() {
    setForm(null);
    setError(null);
    await load();
    onChanged();
  }

  async function run(fn: () => Promise<void>) {
    try {
      await fn();
      await changed();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
  }

  const supabase = getSupabaseBrowserClient();
  async function linkAndCheck(transactionId: string, fn: () => Promise<void>) {
    await fn();
    const left = await unallocatedIncome(supabase, transactionId);
    if (left > 0) setRemainder({ transactionId, satang: left });
  }
  const splitName = (id: string) => data?.splits.find((s) => s.split_id === id)?.participant_name_snapshot ?? "";

  return (
    <Dialog title="Shared expense" onClose={onClose} wide>
      {!data && !error ? <Spinner /> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data ? (
        <div className="space-y-4 text-sm">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-medium">{data.summary.title}</h3>
              <StatusBadge status={data.summary.status} />
            </div>
            <p className="text-muted">
              {formatDate(data.summary.expense_date)} · total {formatSatang(numericToSatang(data.summary.total_amount))} · your share{" "}
              {formatSatang(numericToSatang(data.summary.personal_share))} · outstanding {formatSatang(numericToSatang(data.summary.outstanding))}
            </p>
            {data.summary.note ? <p className="mt-1">{data.summary.note}</p> : null}
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[520px] text-left">
              <thead className="border-b border-border bg-background text-xs uppercase text-muted">
                <tr>
                  <th className="px-3 py-2">Participant</th>
                  <th className="px-3 py-2 text-right">Share</th>
                  <th className="px-3 py-2 text-right">Repaid</th>
                  <th className="px-3 py-2 text-right">Outstanding</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.splits.map((s) => (
                  <tr key={s.split_id} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">{s.is_owner ? `${s.participant_name_snapshot} (you)` : s.participant_name_snapshot}</td>
                    <td className="px-3 py-2 text-right">{formatSatang(numericToSatang(s.share_amount))}</td>
                    <td className="px-3 py-2 text-right">{s.is_owner ? "—" : formatSatang(numericToSatang(s.paid_amount))}</td>
                    <td className="px-3 py-2 text-right">{s.is_owner ? "—" : formatSatang(numericToSatang(s.remaining_amount))}</td>
                    <td className="px-3 py-2">
                      {!s.is_owner && numericToSatang(s.remaining_amount) > 0 ? (
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button variant="secondary" onClick={() => setForm({ kind: "manual", split: s })}>
                            Record repayment
                          </Button>
                          <Button variant="secondary" onClick={() => setForm({ kind: "bank", split: s })}>
                            Link bank transaction
                          </Button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {remainder ? <RemainderDialog transactionId={remainder.transactionId} remainingSatang={remainder.satang} onDone={() => setRemainder(null)} /> : null}
          {form?.kind === "manual" ? (
            <ManualForm split={form.split} onCancel={() => setForm(null)} onSubmit={(v) => run(() => addSettlement(supabase, { splitId: form.split.split_id, ...v }))} />
          ) : null}
          {form?.kind === "bank" ? (
            <BankForm
              split={form.split}
              onCancel={() => setForm(null)}
              onSubmit={(income, amountSatang, note) =>
                run(() => linkAndCheck(income.id, () => addSettlement(supabase, { splitId: form.split.split_id, amountSatang, settledOn: income.transaction_date, note, transactionId: income.id })))
              }
            />
          ) : null}
          {form?.kind === "linkExisting" ? (
            <BankForm
              split={form.split}
              fixedAmountSatang={numericToSatang(form.settlement.amount)}
              onCancel={() => setForm(null)}
              onSubmit={(income) => run(() => linkAndCheck(income.id, () => linkSettlement(supabase, form.settlement.id, income.id)))}
            />
          ) : null}

          <div>
            <h4 className="mb-1.5 font-medium">Repayment history</h4>
            {data.settlements.length === 0 ? (
              <p className="text-muted">No repayments recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {data.settlements.map((st) => {
                  const split = data.splits.find((s) => s.split_id === st.expense_split_id);
                  return (
                    <li key={st.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="w-24 text-muted">{formatDate(st.settled_on)}</span>
                      <span className="min-w-0 flex-1">
                        {splitName(st.expense_split_id)} · <strong>{formatSatang(numericToSatang(st.amount))}</strong>
                        {st.note ? <span className="text-muted"> · {st.note}</span> : null}
                        <span className="ml-2 rounded bg-background px-1.5 py-0.5 text-xs text-muted">{st.transaction_id ? "Linked to bank" : "Manual"}</span>
                      </span>
                      {st.transaction_id ? (
                        <Button variant="ghost" onClick={() => void run(() => linkSettlement(supabase, st.id, null))}>
                          Unlink
                        </Button>
                      ) : split ? (
                        <Button variant="ghost" onClick={() => setForm({ kind: "linkExisting", split, settlement: st })}>
                          Link to bank
                        </Button>
                      ) : null}
                      <Button variant="ghost" className="text-danger" onClick={() => void run(() => deleteSettlement(supabase, st.id))}>
                        Delete
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="flex justify-end">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

function ManualForm({
  split,
  onCancel,
  onSubmit,
}: {
  split: SplitBalance;
  onCancel: () => void;
  onSubmit: (v: { amountSatang: number; settledOn: string; note: string }) => void;
}) {
  const remaining = numericToSatang(split.remaining_amount);
  const [amount, setAmount] = useState(satangToDecimalString(remaining));
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const parsed = parseUserAmountToSatang(amount);
  const error = parsed === null || parsed <= 0 ? "Enter a valid amount." : parsed > remaining ? `At most ${formatSatang(remaining)} is still owed.` : null;
  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <h4 className="font-medium">Record repayment from {split.participant_name_snapshot}</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Amount" htmlFor="rp-amount" error={error ?? undefined}>
          <Input id="rp-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Date" htmlFor="rp-date">
          <Input id="rp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note (optional)" htmlFor="rp-note">
          <Input id="rp-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={error !== null || !date} onClick={() => onSubmit({ amountSatang: parsed as number, settledOn: date, note })}>
          Save repayment
        </Button>
      </div>
    </div>
  );
}

function BankForm({
  split,
  fixedAmountSatang,
  onCancel,
  onSubmit,
}: {
  split: SplitBalance;
  /** When linking an existing repayment its amount is fixed. */
  fixedAmountSatang?: number;
  onCancel: () => void;
  onSubmit: (income: LinkableIncome, amountSatang: number, note: string) => void;
}) {
  const [options, setOptions] = useState<LinkableIncome[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Accounts linked to this participant's contact; when present, only their transfers are listed at first.
  const [accountIds, setAccountIds] = useState<string[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [txId, setTxId] = useState("");
  const [amount, setAmount] = useState("");
  const remaining = numericToSatang(split.remaining_amount);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    (split.contact_id ? contactMerchantIds(supabase, split.contact_id) : Promise.resolve([] as string[]))
      .then((ids) => {
        if (!active) return null;
        setAccountIds(ids);
        return listLinkableIncome(supabase, ids.length > 0 && !showAll ? ids : undefined);
      })
      .then((rows) => {
        if (active && rows) {
          setOptions(rows);
          setTxId("");
        }
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load incoming transactions."));
    return () => {
      active = false;
    };
  }, [split.contact_id, showAll]);

  const chosen = options?.find((o) => o.id === txId);
  const limit = chosen ? Math.min(chosen.availableSatang, fixedAmountSatang ?? remaining) : 0;
  const parsed = fixedAmountSatang ?? parseUserAmountToSatang(amount);
  const amountError =
    !chosen ? null : parsed === null || parsed <= 0 ? "Enter a valid amount." : parsed > chosen.availableSatang ? `Only ${formatSatang(chosen.availableSatang)} of this transaction is unallocated.` : parsed > remaining && fixedAmountSatang === undefined ? `At most ${formatSatang(remaining)} is still owed.` : null;

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <h4 className="font-medium">Link an incoming transaction for {split.participant_name_snapshot}</h4>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!options && !error ? <Spinner /> : null}
      {accountIds && accountIds.length > 0 ? (
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show all incoming transactions (currently only {split.participant_name_snapshot}&apos;s linked accounts)
        </label>
      ) : null}
      {options && options.length === 0 ? <p className="text-muted">No incoming transactions with unallocated money{accountIds && accountIds.length > 0 && !showAll ? " from this contact's accounts" : ""}.</p> : null}
      {options && options.length > 0 ? (
        <>
          <Field label="Incoming transaction" htmlFor="bk-tx">
            <Select
              id="bk-tx"
              value={txId}
              onChange={(e) => {
                setTxId(e.target.value);
                const o = options.find((x) => x.id === e.target.value);
                if (o) setAmount(satangToDecimalString(Math.min(o.availableSatang, remaining)));
              }}
            >
              <option value="">Choose…</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {formatDate(o.transaction_date)} · {o.description} · {formatSatang(o.availableSatang)} available
                </option>
              ))}
            </Select>
          </Field>
          {fixedAmountSatang === undefined ? (
            <Field label="Amount to allocate" htmlFor="bk-amount" error={amountError ?? undefined}>
              <Input id="bk-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
          ) : (
            <p className="text-sm">
              Repayment of {formatSatang(fixedAmountSatang)}
              {chosen && fixedAmountSatang > limit ? <span className="text-danger"> exceeds what is available on this transaction.</span> : null}
            </p>
          )}
          <p className="text-xs text-muted">The repayment date becomes the date of the bank transaction, and the transfer is no longer counted as income.</p>
        </>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!chosen || amountError !== null || parsed === null} onClick={() => chosen && onSubmit(chosen, parsed as number, "")}>
          Link
        </Button>
      </div>
    </div>
  );
}
