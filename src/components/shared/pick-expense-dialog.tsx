"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Input, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { sharedExpenseIdsFor } from "@/lib/db/shared";
import { descriptionOrContactFilter } from "@/lib/db/transactions";
import { formatDate } from "@/lib/utils/date";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

/** Picks an expense that has no split yet, so a shared expense can be created from the Shared expenses page. */
export function PickExpenseDialog({ onClose, onPick }: { onClose: () => void; onPick: (transaction: TransactionRow) => void }) {
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<TransactionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        let query = supabase.from("transaction_list").select("*").eq("transaction_type", "EXPENSE");
        const q = search.trim();
        if (q) query = query.or(descriptionOrContactFilter(q));
        const { data, error: e } = await query.order("transaction_date", { ascending: false }).order("id").limit(100);
        if (e) throw new Error("Could not load expenses.");
        const list = data as unknown as TransactionRow[];
        const split = await sharedExpenseIdsFor(supabase, list.map((t) => t.id));
        if (active) {
          setRows(list.filter((t) => !split.has(t.id)).slice(0, 30));
          setError(null);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Could not load expenses.");
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search]);

  return (
    <Dialog title="New shared expense" onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Pick the expense you paid. Expenses that are already split are not listed.</p>
        <Input autoFocus aria-label="Search expenses" placeholder="Search description" value={search} onChange={(e) => setSearch(e.target.value)} />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {rows === null && !error ? <Spinner label="Loading" /> : null}
        {rows && rows.length === 0 ? <p className="text-muted">No expenses without a split match.</p> : null}
        {rows && rows.length > 0 ? (
          <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {rows.map((t) => (
              <li key={t.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-background" onClick={() => onPick(t)}>
                  <span className="min-w-0">
                    <span className="block truncate">{t.contact_name ?? t.description}</span>
                    <span className="block text-xs text-muted">{formatDate(t.transaction_date)}</span>
                  </span>
                  <span className="whitespace-nowrap font-medium">{formatSatang(numericToSatang(t.amount))}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
