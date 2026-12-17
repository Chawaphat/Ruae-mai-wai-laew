"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Alert, Button, Card, EmptyState, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { TreatmentForm } from "@/components/treatment/treatment-form";
import { TreatmentStatusBadge } from "@/components/treatment/status-badge";
import { TreatmentDetailDialog } from "@/components/treatment/treatment-detail-dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listTreatments, type TreatmentSummary } from "@/lib/db/treatments";
import { KIND_LABEL, STATUS_LABEL, type TreatmentStatus } from "@/lib/treatment/status";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang } from "@/lib/utils/money";

const sat = (n: number) => numericToSatang(n);

export function TreatmentView() {
  const [items, setItems] = useState<TreatmentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<TreatmentStatus | "">("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const reload = useCallback(() => {
    listTreatments(getSupabaseBrowserClient())
      .then((r) => {
        setItems(r);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load treatments."));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const active = useMemo(() => (items ?? []).filter((t) => !t.is_cancelled), [items]);
  const overview = useMemo(
    () => ({
      received: active.reduce((a, t) => a + sat(t.received_total), 0),
      paid: active.reduce((a, t) => a + sat(t.paid_total), 0),
      unmatched: active.filter((t) => !t.is_acknowledged).reduce((a, t) => a + sat(t.held_amount) + sat(t.unreimbursed_amount), 0),
      pending: active.filter((t) => t.status === "PENDING" || t.status === "PARTIAL" || t.status === "UNBALANCED").length,
      completed: active.filter((t) => t.status === "COMPLETED").length,
    }),
    [active],
  );

  const shown = (items ?? []).filter((t) => {
    if (status && t.status !== status) return false;
    if (search && !`${t.title} ${t.contact_name ?? ""}`.toLowerCase().includes(search.toLowerCase())) return false;
    const day = t.created_at.slice(0, 10);
    return (!from || day >= from) && (!to || day <= to);
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Transaction Treatment"
        description="Money that passes through your account without being your income or spending."
        action={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden /> New treatment
          </Button>
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!items && !error ? <Spinner /> : null}
      {items ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[
              ["Pass-through received", formatSatang(overview.received)],
              ["Pass-through paid", formatSatang(overview.paid)],
              ["Unmatched amount", formatSatang(overview.unmatched)],
              ["Pending / needs action", String(overview.pending)],
              ["Completed", String(overview.completed)],
            ].map(([label, value]) => (
              <Card key={label}>
                <div className="text-xs text-muted">{label}</div>
                <div className="mt-1 text-lg font-semibold">{value}</div>
              </Card>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Search" className="w-48" placeholder="Search title or person" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select aria-label="Status" className="w-44" value={status} onChange={(e) => setStatus(e.target.value as TreatmentStatus | "")}>
              <option value="">All statuses</option>
              {(Object.keys(STATUS_LABEL) as TreatmentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
            <Input aria-label="Created from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input aria-label="Created to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {shown.length === 0 ? (
            <EmptyState title="No treatments" description="Create one, or use “Set treatment” on a transaction." />
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2">Treatment</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Received</th>
                    <th className="px-3 py-2 text-right">Paid</th>
                    <th className="px-3 py-2 text-right">Held</th>
                    <th className="px-3 py-2 text-right">Not reimbursed</th>
                    <th className="px-3 py-2">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((t) => (
                    <tr key={t.id} className="cursor-pointer border-b border-border last:border-0 hover:bg-background" onClick={() => setOpen(t.id)}>
                      <td className="px-3 py-2">
                        <span className="font-medium">{t.title}</span>
                        <div className="text-xs text-muted">
                          {KIND_LABEL[t.kind]}
                          {t.contact_name ? ` · ${t.contact_name}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <TreatmentStatusBadge status={t.status} />
                      </td>
                      <td className="px-3 py-2 text-right">{formatSatang(sat(t.received_total))}</td>
                      <td className="px-3 py-2 text-right">{formatSatang(sat(t.paid_total))}</td>
                      <td className="px-3 py-2 text-right">{formatSatang(sat(t.held_amount))}</td>
                      <td className="px-3 py-2 text-right">{formatSatang(sat(t.unreimbursed_amount))}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted">{formatDate(t.created_at.slice(0, 10))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      ) : null}
      {creating ? (
        <Dialog title="New treatment" onClose={() => setCreating(false)}>
          <TreatmentForm
            onCancel={() => setCreating(false)}
            onSaved={(id) => {
              setCreating(false);
              reload();
              setOpen(id);
            }}
          />
        </Dialog>
      ) : null}
      {open ? <TreatmentDetailDialog treatmentId={open} onClose={() => setOpen(null)} onChanged={reload} /> : null}
    </div>
  );
}
