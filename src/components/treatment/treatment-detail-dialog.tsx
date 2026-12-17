"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Input, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { TreatmentForm } from "@/components/treatment/treatment-form";
import { TreatmentStatusBadge } from "@/components/treatment/status-badge";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  deleteTreatment,
  linkTransaction,
  listAssignableTransactions,
  listTreatmentAllocations,
  listTreatments,
  setTreatmentAcknowledged,
  setTreatmentCancelled,
  unlinkTransaction,
  type AllocationView,
  type AssignableTransaction,
  type TreatmentSummary,
} from "@/lib/db/treatments";
import { KIND_LABEL, STATUS_HELP } from "@/lib/treatment/status";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang, satangToDecimalString } from "@/lib/utils/money";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-background p-2">
      <div className="text-xs text-muted">{label}</div>
      <div className="font-medium">{formatSatang(numericToSatang(value))}</div>
    </div>
  );
}

export function TreatmentDetailDialog({ treatmentId, onClose, onChanged }: { treatmentId: string; onClose: () => void; onChanged: () => void }) {
  const [treatment, setTreatment] = useState<TreatmentSummary | null>(null);
  const [slices, setSlices] = useState<AllocationView[]>([]);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<AssignableTransaction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    try {
      const [all, s] = await Promise.all([listTreatments(supabase), listTreatmentAllocations(supabase, treatmentId)]);
      setTreatment(all.find((t) => t.id === treatmentId) ?? null);
      setSlices(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the treatment.");
    }
  }, [treatmentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!picking) return;
    let active = true;
    listAssignableTransactions(getSupabaseBrowserClient(), search)
      .then((o) => active && setOptions(o))
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load transactions."));
    return () => {
      active = false;
    };
  }, [picking, search]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      setOptions(null);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  if (editing && treatment) {
    return (
      <Dialog title="Edit treatment" onClose={() => setEditing(false)}>
        <TreatmentForm
          existing={treatment}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void load();
            onChanged();
          }}
        />
      </Dialog>
    );
  }

  const supabase = getSupabaseBrowserClient();
  return (
    <Dialog title={treatment?.title ?? "Treatment"} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!treatment && !error ? <Spinner /> : null}
        {treatment ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <TreatmentStatusBadge status={treatment.status} />
              <span className="text-muted">
                {KIND_LABEL[treatment.kind]}
                {treatment.contact_name ? ` · ${treatment.contact_name}` : ""}
                {treatment.expected_amount ? ` · expected ${formatSatang(numericToSatang(treatment.expected_amount))}` : ""}
              </span>
            </div>
            <p className="text-muted">
              {treatment.is_acknowledged ? "You marked this transfer as completed, so it is treated as accounted for." : STATUS_HELP[treatment.status]}
            </p>
            {treatment.note ? <p>{treatment.note}</p> : null}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat label="Received" value={treatment.received_total} />
              <Stat label="Paid out" value={treatment.paid_total} />
              <Stat label="Held (still available)" value={treatment.held_amount} />
              <Stat label="Paid, not reimbursed" value={treatment.unreimbursed_amount} />
              <Stat label="Matched" value={treatment.settled_amount} />
              <Stat label="Excess" value={treatment.excess_amount} />
            </div>

            <h3 className="font-medium">Linked transactions</h3>
            {slices.length === 0 ? <p className="text-muted">Nothing linked yet.</p> : null}
            <ul className="divide-y divide-border">
              {slices.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <div>{s.description}</div>
                    <div className="text-xs text-muted">
                      {formatDate(s.transaction_date)} · {s.transaction_type === "INCOME" ? "In" : "Out"} {formatSatang(s.amountSatang)} of {formatSatang(s.transactionSatang)}
                    </div>
                  </div>
                  <Button variant="ghost" disabled={busy} onClick={() => void run(() => unlinkTransaction(supabase, s.transaction_id, treatmentId))}>
                    Unlink
                  </Button>
                </li>
              ))}
            </ul>

            {picking && !treatment.is_cancelled ? (
              <div className="space-y-2 rounded-xl border border-border p-2">
                <Input aria-label="Search transactions" placeholder="Search description…" value={search} onChange={(e) => setSearch(e.target.value)} />
                {!options ? <Spinner /> : null}
                {options?.length === 0 ? <p className="text-muted">No transactions with money left to link.</p> : null}
                <ul className="max-h-56 divide-y divide-border overflow-y-auto">
                  {options?.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 py-1.5">
                      <div>
                        <div>{o.description}</div>
                        <div className="text-xs text-muted">
                          {formatDate(o.transaction_date)} · {o.transaction_type === "INCOME" ? "In" : "Out"} · free {formatSatang(o.freeSatang)}
                        </div>
                      </div>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        title={`Link ${satangToDecimalString(o.freeSatang)}`}
                        onClick={() => void run(() => linkTransaction(supabase, o.id, treatmentId, o.freeSatang))}
                      >
                        Link all free
                      </Button>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted">For a partial amount, use “Set treatment” on the transaction itself.</p>
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {!treatment.is_cancelled ? (
                <Button variant="secondary" onClick={() => setPicking((p) => !p)}>
                  {picking ? "Hide linking" : "Link a transaction"}
                </Button>
              ) : null}
              {treatment.kind === "TRANSFER" && !treatment.is_cancelled && (treatment.allocation_count > 0 || treatment.is_acknowledged) ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  title="Use this when the other side of the transfer is not imported (e.g. another bank). It will count as completed and no longer as unmatched."
                  onClick={() => void run(() => setTreatmentAcknowledged(supabase, treatmentId, !treatment.is_acknowledged))}
                >
                  {treatment.is_acknowledged ? "Reopen" : "Mark as completed"}
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => void run(() => setTreatmentCancelled(supabase, treatmentId, !treatment.is_cancelled))}>
                {treatment.is_cancelled ? "Restore" : "Cancel treatment"}
              </Button>
              {treatment.allocation_count === 0 ? (
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() =>
                    void (async () => {
                      setBusy(true);
                      try {
                        await deleteTreatment(supabase, treatmentId);
                        onChanged();
                        onClose();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : "Could not delete.");
                        setBusy(false);
                      }
                    })()
                  }
                >
                  Delete
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
