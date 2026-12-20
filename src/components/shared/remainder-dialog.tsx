"use client";

import { useState } from "react";
import { Alert, Button } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { countRemainderAsOtherIncome } from "@/lib/db/shared";
import { formatSatang } from "@/lib/utils/money";

/** Asks what to do with the unallocated rest of an incoming transaction after a repayment was linked. */
export function RemainderDialog({ transactionId, remainingSatang, onDone }: { transactionId: string; remainingSatang: number; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function countAll() {
    setBusy(true);
    try {
      await countRemainderAsOtherIncome(getSupabaseBrowserClient(), transactionId);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  return (
    <Dialog title="Money left on this transaction" onClose={onDone}>
      <div className="space-y-3 text-sm">
        <p>
          <strong>{formatSatang(remainingSatang)}</strong> of this transfer is still unallocated. Count it as Other Income now?
        </p>
        <p className="text-muted">If not, it stays available so you can use it for another shared expense.</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onDone}>
            Keep available
          </Button>
          <Button disabled={busy} onClick={() => void countAll()}>
            Count as Other Income
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
