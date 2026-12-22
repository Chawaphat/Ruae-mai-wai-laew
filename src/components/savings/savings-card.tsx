"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { listSavingsAccounts, savingsFlows, type SavingsAccount, type SavingsFlow } from "@/lib/db/savings";
import { formatMonth } from "@/lib/utils/date";
import { formatSatang } from "@/lib/utils/money";

/** Savings are shown apart from spending: what went into (and came out of) each account in the period. */
export function SavingsCard({ year, month, incomeSatang }: { year: number; month: number | null; incomeSatang: number }) {
  const [accounts, setAccounts] = useState<SavingsAccount[] | null>(null);
  const [flows, setFlows] = useState<SavingsFlow[]>([]);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    Promise.all([listSavingsAccounts(supabase), savingsFlows(supabase, year, month)])
      .then(([a, f]) => {
        if (!active) return;
        setAccounts(a.filter((x) => !x.is_archived));
        setFlows(f);
      })
      .catch(() => active && setAccounts([]));
    return () => {
      active = false;
    };
  }, [year, month]);

  const rows = useMemo(
    () => (accounts ?? []).map((a) => ({ account: a, flow: flows.find((f) => f.accountId === a.id) ?? { accountId: a.id, depositedSatang: 0, withdrawnSatang: 0 } })),
    [accounts, flows],
  );
  const deposited = rows.reduce((a, r) => a + r.flow.depositedSatang, 0);
  const withdrawn = rows.reduce((a, r) => a + r.flow.withdrawnSatang, 0);
  const net = deposited - withdrawn;
  const balance = rows.reduce((a, r) => a + r.account.estimatedSatang, 0);

  if (!accounts || accounts.length === 0) return null;
  return (
    <Card>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-medium">Savings</h2>
        <Link href="/savings" className="text-sm text-primary hover:underline">
          Manage savings
        </Link>
      </div>
      <p className="mb-3 text-xs text-muted">Money moved to or from your savings accounts in {month ? formatMonth(year, month) : year}. It is not counted as spending.</p>
      <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
        <div>
          <div className="text-xs text-muted">Saved</div>
          <div className="font-medium text-primary">{formatSatang(deposited)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Withdrawn</div>
          <div className="font-medium">{formatSatang(withdrawn)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Net saved{incomeSatang > 0 ? " · of income" : ""}</div>
          <div className="font-medium">
            {formatSatang(net)}
            {incomeSatang > 0 ? <span className="ml-1 text-xs text-muted">({Math.round((net / incomeSatang) * 100)}%)</span> : null}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">Total balance (estimate)</div>
          <div className="font-medium">{formatSatang(balance)}</div>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-border rounded-lg border border-border text-sm">
        {rows.map(({ account, flow }) => (
          <li key={account.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
            <span>{account.name}</span>
            <span className="flex items-center gap-3 text-xs text-muted">
              {flow.depositedSatang > 0 ? <span className="text-primary">+{formatSatang(flow.depositedSatang)}</span> : null}
              {flow.withdrawnSatang > 0 ? <span>−{formatSatang(flow.withdrawnSatang)}</span> : null}
              <span className="text-sm font-medium text-foreground">{formatSatang(account.estimatedSatang)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
