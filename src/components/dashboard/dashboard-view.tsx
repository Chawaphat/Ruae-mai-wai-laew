"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Alert, Card, EmptyState, Spinner } from "@/components/ui";
import { PeriodSelector } from "@/components/ui/period-selector";
import { EChart } from "./echart";
import { useCategories } from "@/hooks/use-categories";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { fetchSummaryRows, recentTransactions, type SummaryRow } from "@/lib/db/transactions";
import { breakdownByCategory, monthlyTrend, summarize, type CategoryBreakdownItem } from "@/lib/utils/summary";
import { formatDate, formatMonth } from "@/lib/utils/date";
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
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState<number | null>(now.getMonth() + 1);
  const { categories } = useCategories();
  const [rows, setRows] = useState<SummaryRow[] | null>(null);
  const [yearRows, setYearRows] = useState<SummaryRow[] | null>(null);
  const [recent, setRecent] = useState<TransactionRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(null);
    setError(null);
    Promise.all([fetchSummaryRows(supabase, year, month), fetchSummaryRows(supabase, year, null), recentTransactions(supabase)])
      .then(([period, whole, latest]) => {
        if (!active) return;
        setRows(period);
        setYearRows(whole);
        setRecent(latest);
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Could not load the dashboard."));
    return () => {
      active = false;
    };
  }, [year, month]);

  const summary = useMemo(() => (rows ? summarize(rows) : null), [rows]);
  const expenses = useMemo(() => (rows ? breakdownByCategory(rows, "EXPENSE", categories) : []), [rows, categories]);
  const incomes = useMemo(() => (rows ? breakdownByCategory(rows, "INCOME", categories) : []), [rows, categories]);
  const trend = useMemo(() => (yearRows ? monthlyTrend(yearRows, year) : []), [yearRows, year]);

  const trendOption = useMemo(
    () => ({
      tooltip: { trigger: "axis", valueFormatter: (v: number) => formatSatang(Math.round(v * 100)) },
      legend: { bottom: 0 },
      grid: { left: 8, right: 8, top: 16, bottom: 36, containLabel: true },
      xAxis: { type: "category", data: trend.map((t) => t.label) },
      yAxis: { type: "value" },
      series: [
        { name: "Income", type: "bar", itemStyle: { color: "#2f9e5f" }, data: trend.map((t) => t.incomeSatang / 100) },
        { name: "Expenses", type: "bar", itemStyle: { color: "#c4453b" }, data: trend.map((t) => t.expenseSatang / 100) },
      ],
    }),
    [trend],
  );

  const periodLabel = month ? formatMonth(year, month) : String(year);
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
        <PeriodSelector year={year} month={month} onChange={(y, m) => (setYear(y), setMonth(m))} />
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!rows && !error ? <Spinner /> : null}

      {summary ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Total income" value={formatSatang(summary.incomeSatang)} tone="text-primary" />
            <Stat label="Total expenses" value={formatSatang(summary.expenseSatang)} tone="text-danger" />
            <Stat label="Net" value={formatSatang(summary.netSatang)} tone={summary.netSatang >= 0 ? "text-primary" : "text-danger"} />
            <Stat label="Transactions" value={String(summary.count)} />
          </div>

          {summary.count === 0 ? (
            <EmptyState title="No transactions in this period" description="Import a statement or pick another month." />
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 font-medium">Expenses by category</h2>
              <Breakdown items={expenses} total={summary.expenseSatang} />
            </Card>
            <Card>
              <h2 className="mb-3 font-medium">Income by category</h2>
              <Breakdown items={incomes} total={summary.incomeSatang} />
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

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <Card>
      <div className="text-sm text-muted">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold", tone)}>{value}</div>
    </Card>
  );
}
