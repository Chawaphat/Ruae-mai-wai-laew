"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Field, Input, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  createContact,
  deleteSharedExpense,
  getSharedExpense,
  listContacts,
  saveSharedExpense,
  type Contact,
} from "@/lib/db/shared";
import { equalSplit, validateShares } from "@/lib/shared/split";
import { formatSatang, numericToSatang, parseUserAmountToSatang, satangToDecimalString } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

const OWNER = "owner";

export function SplitDialog({
  transaction,
  sharedExpenseId,
  onClose,
  onSaved,
  presets,
}: {
  transaction: TransactionRow;
  /** Set when the transaction is already split: the dialog then edits that split. */
  sharedExpenseId: string | null;
  onClose: () => void;
  onSaved: () => void;
  /** Friends and amounts to start a new split with (e.g. from a monthly plan). */
  presets?: { contactId: string; shareSatang: number }[];
}) {
  const paid = numericToSatang(transaction.amount);
  const [totalText, setTotalText] = useState(satangToDecimalString(paid));
  const parsedTotal = parseUserAmountToSatang(totalText);
  const total = parsedTotal ?? paid;
  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [title, setTitle] = useState(transaction.description);
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<"EQUAL" | "CUSTOM">("EQUAL");
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    (async () => {
      try {
        const [all, existing] = await Promise.all([listContacts(supabase), sharedExpenseId ? getSharedExpense(supabase, sharedExpenseId) : null]);
        if (!active) return;
        if (existing) {
          setTitle(existing.summary.title);
          setTotalText(satangToDecimalString(numericToSatang(existing.summary.total_amount)));
          setNote(existing.summary.note ?? "");
          setMethod(existing.summary.split_method);
          const others = existing.splits.filter((s) => !s.is_owner && s.contact_id);
          setSelected(others.map((s) => s.contact_id as string));
          const values: Record<string, string> = {};
          for (const s of existing.splits) values[s.is_owner ? OWNER : (s.contact_id as string)] = satangToDecimalString(numericToSatang(s.share_amount));
          setCustom(values);
          const inSplit = new Set(others.map((s) => s.contact_id));
          setContacts(all.filter((c) => !c.is_archived || inSplit.has(c.id)));
        } else if (presets && presets.length > 0) {
          const ids = presets.map((x) => x.contactId);
          setSelected(ids);
          setMethod("CUSTOM");
          const values: Record<string, string> = {};
          for (const x of presets) values[x.contactId] = satangToDecimalString(x.shareSatang);
          values[OWNER] = satangToDecimalString(Math.max(0, paid - presets.reduce((a, x) => a + x.shareSatang, 0)));
          setCustom(values);
          setContacts(all.filter((c) => !c.is_archived || ids.includes(c.id)));
        } else {
          setContacts(all.filter((c) => !c.is_archived));
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Could not load the split.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- presets only seed a new split once
  }, [sharedExpenseId]);

  const keys = useMemo(() => [OWNER, ...selected], [selected]);
  const equal = useMemo(() => equalSplit(total, keys.length), [total, keys.length]);
  // In custom mode your share is whatever the friends do not take.
  const friendShares = selected.map((k) => (custom[k]?.trim() ? parseUserAmountToSatang(custom[k]) : null));
  const ownerAuto = total - friendShares.reduce<number>((a, b) => a + (b ?? 0), 0);
  const shares: Array<number | null> = method === "EQUAL" ? equal : [ownerAuto, ...friendShares];
  const validation = validateShares(total, shares);
  const sum = shares.reduce<number>((a, b) => a + (b ?? 0), 0);
  const nameOf = (id: string) => contacts.find((c) => c.id === id)?.name ?? "Unknown";

  function switchMethod(next: "EQUAL" | "CUSTOM") {
    // Start custom amounts from the current equal split so only tweaks are needed.
    if (next === "CUSTOM" && keys.every((k) => !custom[k])) {
      setCustom(Object.fromEntries(keys.map((k, i) => [k, satangToDecimalString(equal[i])])));
    }
    setMethod(next);
  }

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function addContact() {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    try {
      const existing = contacts.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
      const contact = existing ?? (await createContact(getSupabaseBrowserClient(), name, ""));
      if (!existing) setContacts((cs) => [...cs, contact].sort((a, b) => a.name.localeCompare(b.name)));
      setSelected((s) => (s.includes(contact.id) ? s : [...s, contact.id]));
      setNewName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the contact.");
    }
  }

  async function save() {
    if (validation || totalError || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await saveSharedExpense(getSupabaseBrowserClient(), {
        transactionId: transaction.id,
        title,
        note,
        method,
        totalSatang: total,
        participants: keys.map((k, i) => ({ contactId: k === OWNER ? null : k, isOwner: k === OWNER, shareSatang: shares[i] as number })),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the split.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!sharedExpenseId) return;
    setBusy(true);
    try {
      await deleteSharedExpense(getSupabaseBrowserClient(), sharedExpenseId);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the split.");
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  const totalError = parsedTotal === null || parsedTotal <= 0 ? "Enter the actual total." : parsedTotal < paid ? `The total cannot be less than the ${formatSatang(paid)} you paid.` : null;
  const sumError =
    validation === "SUM_MISMATCH" ? `Shares add up to ${formatSatang(sum)}, but the total is ${formatSatang(total)} (${formatSatang(total - sum)} left).` : validation;

  return (
    <Dialog title={sharedExpenseId ? "Edit split" : "Split expense"} onClose={onClose} wide>
      {loading ? (
        <Spinner />
      ) : (
        <div className="space-y-4">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <p className="text-sm text-muted">
            Original transaction: {transaction.description} · <strong>{formatSatang(paid)}</strong> (you paid)
          </p>
          {presets && presets.length > 0 ? (
            <p className="text-xs text-muted">
              A shared expense always covers the whole {formatSatang(paid)} bill. Your share is whatever is left after your friends&apos; shares, so it also includes your other parts (e.g. Shopping). Only the friends&apos; shares are owed to you; your personal category split is unchanged.
            </p>
          ) : null}
          <Field label="Actual total to split" htmlFor="split-total">
            <Input id="split-total" inputMode="decimal" className="w-40" value={totalText} onChange={(e) => setTotalText(e.target.value)} />
          </Field>
          {totalError ? (
            <p role="alert" className="-mt-2 text-sm text-danger">
              {totalError}
            </p>
          ) : parsedTotal !== null && parsedTotal > paid ? (
            <p className="-mt-2 text-xs text-muted">
              The total is {formatSatang(parsedTotal - paid)} more than this transaction (e.g. an extra cost paid separately). Shares are calculated on {formatSatang(parsedTotal)}, so friends&apos; repayments will match.
            </p>
          ) : (
            <p className="-mt-2 text-xs text-muted">Raise this if the real cost is higher than what this transaction paid.</p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title" htmlFor="split-title">
              <Input id="split-title" value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Split method" htmlFor="split-method">
              <Select id="split-method" value={method} onChange={(e) => switchMethod(e.target.value as "EQUAL" | "CUSTOM")}>
                <option value="EQUAL">Equal (including you)</option>
                <option value="CUSTOM">Custom amounts</option>
              </Select>
            </Field>
          </div>
          <Field label="Note (optional)" htmlFor="split-note">
            <Input id="split-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>

          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Participants</legend>
            <ul className="space-y-1.5 rounded-lg border border-border p-2 text-sm">
              <li className="flex items-center gap-2">
                <span className="flex-1 font-medium">
                  Me (always included)
                  {method === "CUSTOM" ? <span className="ml-1 text-xs font-normal text-muted">· the rest, calculated automatically</span> : null}
                </span>
                <ShareCell method="EQUAL" value="" satang={method === "CUSTOM" ? ownerAuto : equal[0]} onChange={() => undefined} label="My share" />
              </li>
              {selected.map((id, i) => (
                <li key={id} className="flex items-center gap-2">
                  <span className="flex-1 truncate">{nameOf(id)}</span>
                  <ShareCell method={method} value={custom[id] ?? ""} satang={equal[i + 1]} onChange={(v) => setCustom((c) => ({ ...c, [id]: v }))} label={`Share for ${nameOf(id)}`} />
                  <Button variant="ghost" aria-label={`Remove ${nameOf(id)}`} onClick={() => toggle(id)}>
                    ✕
                  </Button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Select
                aria-label="Add a contact"
                className="w-48"
                value=""
                onChange={(e) => e.target.value && toggle(e.target.value)}
              >
                <option value="">Add contact…</option>
                {contacts
                  .filter((c) => !selected.includes(c.id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
              <Input aria-label="New contact name" placeholder="or new contact name" className="w-48" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <Button variant="secondary" disabled={!newName.trim()} onClick={() => void addContact()}>
                Add new
              </Button>
            </div>
          </fieldset>

          {selected.length === 0 ? <p className="text-sm text-muted">Add at least one other participant.</p> : sumError ? <p role="alert" className="text-sm text-danger">{sumError}</p> : <p className="text-sm text-primary">Shares add up to {formatSatang(total)}.</p>}

          {confirmDelete ? (
            <Alert tone="warning">
              This removes the split and all its recorded repayments. The bank transactions stay.
              <div className="mt-2 flex gap-2">
                <Button variant="danger" disabled={busy} onClick={() => void remove()}>
                  Delete split
                </Button>
                <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </div>
            </Alert>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            {sharedExpenseId ? (
              <Button variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
                Delete split
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={busy || selected.length === 0 || validation !== null || totalError !== null || !title.trim()} onClick={() => void save()}>
                {busy ? "Saving…" : "Save split"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function ShareCell({
  method,
  value,
  satang,
  onChange,
  label,
}: {
  method: "EQUAL" | "CUSTOM";
  value: string;
  satang: number | undefined;
  onChange: (v: string) => void;
  label: string;
}) {
  if (method === "EQUAL") return <span className="w-28 text-right font-medium">{satang === undefined ? "" : formatSatang(satang)}</span>;
  return <Input aria-label={label} inputMode="decimal" className="w-28 text-right" placeholder="0.00" value={value} onChange={(e) => onChange(e.target.value)} />;
}
