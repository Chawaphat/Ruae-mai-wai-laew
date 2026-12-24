"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, EmptyState, Spinner } from "@/components/ui";
import { PeriodSelector } from "@/components/ui/period-selector";
import { EChart } from "./echart";
import { SavingsCard } from "@/components/savings/savings-card";
import { MonthlyCommitmentsCard } from "@/components/recurring/monthly-commitments-card";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { fetchAccountBalance, recentTransactions, type AccountBalance } from "@/lib/db/transactions";
import { fetchOutstandingSatang, fetchReportRows, fetchReportRowsByPlanMonth, fetchSettlements } from "@/lib/db/shared";
import { fetchAllocationReport, fetchUnmatchedSatang } from "@/lib/db/treatments";
import { buildCashMovement, type AllocationReportRow } from "@/lib/treatment/cash-movement";
import { buildReport, reimbursementsByMonth, toChartRows, type ReportRow, type ReportView } from "@/lib/shared/report";
import { breakdownByCategory, monthlyTrend, type CategoryBreakdownItem } from "@/lib/utils/summary";
import { cycleYearRange, formatDate } from "@/lib/utils/date";
import { usePeriod } from "@/hooks/use-period";
import { formatSatang, numericToSatang } from "@/lib/utils/money";
import { categoryLabel } from "@/lib/utils/category-label";
import { cn } from "@/lib/utils/cn";
import type { TransactionRow } from "@/types";

const PALETTE = ["#2f9e5f", "#5aa9a1", "#8bbf6a", "#c9a24a", "#d98a5b", "#c4453b", "#7a8fc4", "#a07bb5", "#8a948e", "#4f7f66"];

function donutOption(items: CategoryBreakdownItem[]) {
  return {
    tooltip: {
      trigger: "item",
      formatter: (p: { name: string; value: number; percent: number }) => `${p.name}<br/>${formatSatang(p.value)} (${p.percent}%)`,
    },
    series: [
      {
        type: "pie",
        radius: ["55%", "80%"],
        label: { show: false },
        data: items.map((i, idx) => ({
          name: categoryLabel(i.name),
          value: i.totalSatang,
          itemStyle: { color: i.color ?? PALETTE[idx % PALETTE.length] },
        })),
      },
    ],
  };
}

function Breakdown({ items, total }: { items: CategoryBreakdownItem[]; total: number }) {
  if (items.length === 0) return <p className="text-sm text-muted">No data for this period.</p>;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-2">
      <EChart option={donutOption(items)} height={220} label="Breakdown by category" />
      <ul className="space-y-2 text-sm">
        {items.map((i, idx) => (
          <li key={i.categoryId ?? "none"} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: i.color ?? PALETTE[idx % PALETTE.length] }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{categoryLabel(i.name)}</span>
            <span className="text-muted">{i.percent}%</span>
            <span className="w-28 text-right font-medium">{formatSatang(i.totalSatang)}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-border pt-2 font-medium">
          <span>Total</span>
          <span>{formatSatang(total)}</span>
        </li>
      </ul>
    </div>
  );
}

export function DashboardView() {
  const { year, setYear, month, setMonth, custom, setCustom, startDay, ready, range, title: periodLabel, rangeLabel } = usePeriod();
  const { categories } = useCategories();
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [planRows, setPlanRows] = useState<ReportRow[] | null>(null);
  const [planYearRows, setPlanYearRows] = useState<ReportRow[] | null>(null);
  const [repayments, setRepayments] = useState<Array<{ amount: number; settled_on: string }>>([]);
  const [yearRepayments, setYearRepayments] = useState<Array<{ amount: number; settled_on: string }>>([]);
  const [outstanding, setOutstanding] = useState(0);
  const [allocRows, setAllocRows] = useState<AllocationReportRow[]>([]);
  const [unmatched, setUnmatched] = useState(0);
  const [balance, setBalance] = useState<AccountBalance | null>(null);
  const [view, setView] = useState<ReportView>("net");
  const [recent, setRecent] = useState<TransactionRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(null);
    setError(null);
    const yearRange = cycleYearRange(year, startDay);
    Promise.all([
      fetchReportRows(supabase, range),
      fetchReportRowsByPlanMonth(supabase, range),
      fetchReportRowsByPlanMonth(supabase, yearRange),
      fetchSettlements(supabase, range),
      fetchSettlements(supabase, yearRange),
      fetchOutstandingSatang(supabase),
      recentTransactions(supabase),
      fetchAllocationReport(supabase, range),
      fetchUnmatchedSatang(supabase),
      fetchAccountBalance(supabase, range),
    ])
      .then(([period, planPeriod, planWhole, periodRepaid, yearRepaid, owed, latest, allocs, open, bal]) => {
        if (!active) return;
        setRows(period);
        setPlanRows(planPeriod);
        setPlanYearRows(planWhole);
        setRepayments(periodRepaid);
        setYearRepayments(yearRepaid);
        setOutstanding(owed);
        setRecent(latest);
        setAllocRows(allocs);
        setUnmatched(open);
        setBalance(bal);
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load the dashboard."));
    return () => {
      active = false;
    };
  }, [year, range, startDay, ready]);

  const report = useMemo(
    () => (rows ? buildReport(rows, repayments.reduce((a, r) => a + numericToSatang(r.amount), 0)) : null),
    [rows, repayments],
  );
  const cash = useMemo(() => (rows ? buildCashMovement(rows, allocRows) : null), [rows, allocRows]);
  const txCount = useMemo(() => (rows ? rows.filter((r) => !r.is_allocation).length : 0), [rows]);
  const chartRows = useMemo(() => (planRows ? toChartRows(planRows, view) : []), [planRows, view]);
  const expenses = useMemo(() => breakdownByCategory(chartRows, "EXPENSE", categories), [chartRows, categories]);
  const incomes = useMemo(() => breakdownByCategory(chartRows, "INCOME", categories), [chartRows, categories]);
  const trend = useMemo(() => (planYearRows ? monthlyTrend(toChartRows(planYearRows, view), year, startDay) : []), [planYearRows, year, view, startDay]);
  const repaidByMonth = useMemo(() => reimbursementsByMonth(yearRepayments, year, startDay), [yearRepayments, year, startDay]);

  const trendOption = useMemo(
    () => ({
      tooltip: { trigger: "axis", valueFormatter: (v: number) => formatSatang(Math.round(v * 100)) },
      legend: { bottom: 0 },
      grid: { left: 8, right: 8, top: 16, bottom: 36, containLabel: true },
      xAxis: { type: "category", data: trend.map((t) => t.label) },
      yAxis: { type: "value" },
      series: [
        { name: "Income", type: "bar", itemStyle: { color: "#2f9e5f" }, data: trend.map((t) => t.incomeSatang / 100) },
        { name: view === "net" ? "Personal expenses" : "Expenses", type: "bar", itemStyle: { color: "#c4453b" }, data: trend.map((t) => t.expenseSatang / 100) },
        { name: "Reimbursements", type: "bar", itemStyle: { color: "#7a8fc4" }, data: repaidByMonth.map((v) => v / 100) },
      ],
    }),
    [trend, repaidByMonth, view],
  );

  const categoryName = (id: string | null) => (() => {
      const name = categories.find((c) => c.id === id)?.name;
      return name ? categoryLabel(name) : "Uncategorized";
    })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted">{periodLabel}</p>
        </div>
        <PeriodSelector year={year} month={month} custom={custom} onCustomChange={setCustom} rangeLabel={rangeLabel} onChange={(y, m) => (setYear(y), setMonth(m), setCustom(null))} />
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!rows && !error ? <Spinner /> : null}

      {report && rows ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Report view">
            <span className="text-muted">Charts show:</span>
            <Button variant={view === "net" ? "primary" : "secondary"} aria-pressed={view === "net"} onClick={() => setView("net")}>
              Net personal view
            </Button>
            <Button variant={view === "gross" ? "primary" : "secondary"} aria-pressed={view === "gross"} onClick={() => setView("gross")}>
              Gross view
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Stat label="Gross income" value={formatSatang(report.grossIncome)} tone="text-primary" hint="Money received, excluding repayments" />
            <Stat label="Gross expenses" value={formatSatang(report.grossExpenses)} tone="text-danger" hint="Full amounts you paid" />
            <Stat label="Reimbursements received" value={formatSatang(report.reimbursements)} hint="Repayments received in this period" />
            <Stat label="Net cash flow" value={formatSatang(report.netCashFlow)} tone={report.netCashFlow >= 0 ? "text-primary" : "text-danger"} hint="Income + reimbursements − gross expenses" />
            <Stat label="Net personal expenses" value={formatSatang(report.netPersonalExpenses)} tone="text-danger" hint="Only your own share" />
            <Stat label="Outstanding receivables" value={formatSatang(outstanding)} hint="Still owed to you (all time)" />
          </div>
          <p className="text-xs text-muted">
            Net cash outflow {formatSatang(report.netCashOutflow)} = gross expenses − reimbursements · {txCount} transaction{txCount === 1 ? "" : "s"}
          </p>

          {balance ? (
            <Card>
              <h2 className="mb-1 font-medium">Account balance</h2>
              <p className="mb-3 text-xs text-muted">
                Read from the running balance printed on your statements. Opening + net cash flow (money in − money out) = closing, so it matches your real bank account even when
                the account already held money before your first import.
              </p>
              <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                <Mini label="Opening balance" value={balance.openingSatang} />
                <Mini label="Money in" value={cash?.moneyIn ?? 0} />
                <Mini label="Money out" value={cash?.moneyOut ?? 0} />
                <Mini label="Closing balance" value={balance.closingSatang} />
              </div>
            </Card>
          ) : null}

          {cash ? (
            <Card>
              <h2 className="mb-1 font-medium">Cash movement</h2>
              <p className="mb-3 text-xs text-muted">
                All money that moved through your account, including pass-through money and own-account transfers that are not income or spending.
              </p>
              <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                <Mini label="Money in" value={cash.moneyIn} />
                <Mini label="Money out" value={cash.moneyOut} />
                <Mini label="Pass-through in" value={cash.passThroughIn} />
                <Mini label="Pass-through out" value={cash.passThroughOut} />
                <Mini label="Transfers in" value={cash.transferIn} />
                <Mini label="Transfers out" value={cash.transferOut} />
                <Mini label="Personal in" value={cash.personalIn} />
                <Mini label="Personal out" value={cash.personalOut} />
              </div>
              <p className="mt-3 text-xs text-muted">
                Unmatched pass-through balance (all time): <strong>{formatSatang(unmatched)}</strong> ·{" "}
                <Link href="/treatment" className="text-primary hover:underline">
                  Manage treatments
                </Link>
              </p>
            </Card>
          ) : null}

          {custom ? null : <MonthlyCommitmentsCard year={year} month={month} />}

          <SavingsCard range={range} label={periodLabel} incomeSatang={report?.grossIncome ?? 0} />

          {rows.length === 0 ? (
            <EmptyState title="No transactions in this period" description="Import a statement or pick another month." />
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 font-medium">Expenses by category ({view === "net" ? "your share" : "full amounts"})</h2>
              <Breakdown items={expenses} total={expenses.reduce((a, i) => a + i.totalSatang, 0)} />
            </Card>
            <Card>
              <h2 className="mb-3 font-medium">Income by category (excl. repayments)</h2>
              <Breakdown items={incomes} total={report.grossIncome} />
            </Card>
          </div>

          <Card>
            <h2 className="mb-3 font-medium">Monthly income and expenses, {year}</h2>
            <EChart option={trendOption} label={`Monthly income and expenses for ${year}`} />
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-medium">Recent transactions</h2>
              <Link href="/transactions" className="text-sm text-primary hover:underline">
                View all
              </Link>
            </div>
            {recent.length === 0 ? (
              <p className="text-sm text-muted">Nothing imported yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {recent.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2">
                    <span className="w-24 shrink-0 text-muted">{formatDate(t.transaction_date)}</span>
                    <span className="min-w-0 flex-1 truncate">{t.description}</span>
                    <span className="hidden text-muted sm:inline">{categoryName(t.category_id)}</span>
                    <span className={cn("w-28 text-right font-medium", t.transaction_type === "INCOME" ? "text-primary" : "")}>
                      {t.transaction_type === "INCOME" ? "+" : "−"}
                      {formatSatang(numericToSatang(t.amount))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <Card>
      <div className="text-sm text-muted">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold", tone)}>{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </Card>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-background p-2">
      <div className="text-xs text-muted">{label}</div>
      <div className="font-medium">{formatSatang(value)}</div>
    </div>
  );
}
