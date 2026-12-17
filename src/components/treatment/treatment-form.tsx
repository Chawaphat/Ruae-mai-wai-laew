"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listContacts, type Contact } from "@/lib/db/shared";
import { createTreatment, getTreatmentSavingsAccount, updateTreatment, type TreatmentSummary } from "@/lib/db/treatments";
import { listSavingsAccounts, type SavingsAccount } from "@/lib/db/savings";
import { KIND_LABEL, type TreatmentKind } from "@/lib/treatment/status";
import { parseUserAmountToSatang } from "@/lib/utils/money";

/** Create (no `existing`) or edit a treatment. The kind is fixed once it exists. */
export function TreatmentForm({
  existing,
  defaultKind = "PASS_THROUGH",
  defaultTitle = "",
  lockKind = false,
  onSaved,
  onCancel,
}: {
  existing?: TreatmentSummary;
  defaultKind?: TreatmentKind;
  defaultTitle?: string;
  /** Hides the type selector (used where only one kind makes sense). */
  lockKind?: boolean;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<TreatmentKind>(existing?.kind ?? defaultKind);
  const [title, setTitle] = useState(existing?.title ?? defaultTitle);
  const [contactId, setContactId] = useState(existing?.contact_id ?? "");
  const [expected, setExpected] = useState(existing?.expected_amount ? String(existing.expected_amount) : "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [accounts, setAccounts] = useState<SavingsAccount[]>([]);
  const [savingsId, setSavingsId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listContacts(getSupabaseBrowserClient())
      .then((c) => setContacts(c.filter((x) => !x.is_archived || x.id === existing?.contact_id)))
      .catch(() => setContacts([]));
  }, [existing?.contact_id]);

  const existingId = existing?.id;
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    listSavingsAccounts(supabase).then(setAccounts).catch(() => setAccounts([]));
    if (existingId) getTreatmentSavingsAccount(supabase, existingId).then((v) => setSavingsId(v ?? "")).catch(() => undefined);
  }, [existingId]);

  const expectedSatang = expected.trim() ? parseUserAmountToSatang(expected) : null;
  const expectedInvalid = expected.trim() !== "" && (expectedSatang === null || expectedSatang <= 0);
  const titleInvalid = title.trim() === "";

  async function save() {
    if (titleInvalid || expectedInvalid) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabaseBrowserClient();
      const input = { title, contactId: contactId || null, expectedSatang, note, savingsAccountId: kind === "TRANSFER" ? savingsId || null : null };
      if (existing) {
        await updateTreatment(supabase, existing.id, input);
        onSaved(existing.id);
      } else {
        onSaved(await createTreatment(supabase, { ...input, kind }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the treatment.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!existing && !lockKind ? (
        <Field label="Type" htmlFor="tf-kind">
          <Select id="tf-kind" value={kind} onChange={(e) => setKind(e.target.value as TreatmentKind)}>
            <option value="PASS_THROUGH">{KIND_LABEL.PASS_THROUGH} (money that is not mine)</option>
            <option value="TRANSFER">{KIND_LABEL.TRANSFER} (between my own accounts)</option>
          </Select>
        </Field>
      ) : null}
      <Field label="Title" htmlFor="tf-title" >
        <Input id="tf-title" value={title} maxLength={120} placeholder="e.g. University tuition" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {kind === "TRANSFER" ? (
        <Field label="Savings account (optional)" htmlFor="tf-savings">
          <Select id="tf-savings" value={savingsId} onChange={(e) => setSavingsId(e.target.value)}>
            <option value="">Not tracked as savings</option>
            {accounts
              .filter((a) => !a.is_archived || a.id === savingsId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
      ) : null}
      <Field label="Related person (optional)" htmlFor="tf-contact">
        <Select id="tf-contact" value={contactId} onChange={(e) => setContactId(e.target.value)}>
          <option value="">None</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Expected amount (optional)"
        htmlFor="tf-expected"
        error={expectedInvalid ? "Enter a valid amount." : undefined}
      >
        <Input
          id="tf-expected"
          inputMode="decimal"
          value={expected}
          placeholder="0.00"
          onChange={(e) => setExpected(e.target.value)}
        />
      </Field>
      <Field label="Note (optional)" htmlFor="tf-note">
        <Input id="tf-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={busy || titleInvalid || expectedInvalid}>
          {existing ? "Save" : "Create"}
        </Button>
      </div>
    </div>
  );
}
