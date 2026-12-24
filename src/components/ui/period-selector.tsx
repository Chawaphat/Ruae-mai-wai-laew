"use client";

import { useState } from "react";
import { CalendarDays, CalendarRange, X } from "lucide-react";
import { Select } from "@/components/ui";
import { cn } from "@/lib/utils/cn";
import { addDays, type DateRange } from "@/lib/utils/date";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function PeriodSelector({
  year,
  month,
  allowYearOnly = true,
  onChange,
  custom = null,
  onCustomChange,
  rangeLabel,
}: {
  year: number;
  month: number | null;
  allowYearOnly?: boolean;
  onChange: (year: number, month: number | null) => void;
  /** Custom date range (to is exclusive); when set it replaces the month/year. */
  custom?: DateRange | null;
  onCustomChange?: (range: DateRange | null) => void;
  /** Shows which dates the selected period covers. */
  rangeLabel?: string;
}) {
  const [picking, setPicking] = useState(false);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const draftValid = draftFrom !== "" && draftTo !== "" && draftFrom <= draftTo;
  const current = new Date().getFullYear();
  const years = Array.from({ length: 8 }, (_, i) => current + 1 - i);
  if (!years.includes(year)) years.push(year);
  const currentMonth = new Date().getMonth() + 1;
  return (
    <div className="relative">
    <div className={cn("flex items-center gap-2", custom && "opacity-50")}>
      <Select
        aria-label="Month"
        className="w-36"
        value={month ?? ""}
        onChange={(e) => onChange(year, e.target.value ? Number(e.target.value) : null)}
      >
        {month === null ? <option value="">Month</option> : null}
        {MONTHS.map((m, i) => (
          <option key={m} value={i + 1}>
            {m}
          </option>
        ))}
      </Select>
      <Select aria-label="Year" className="w-24" value={year} onChange={(e) => onChange(Number(e.target.value), month)}>
        {years.sort((a, b) => b - a).map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </Select>
      {allowYearOnly ? (
        <button
          type="button"
          aria-pressed={month === null}
          aria-label="Whole year"
          title="Whole year"
          onClick={() => onChange(year, month === null ? currentMonth : null)}
          className={cn(
            "inline-flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors",
            month === null ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface text-muted hover:border-primary hover:text-foreground",
          )}
        >
          <CalendarRange className="size-4" aria-hidden />
        </button>
      ) : null}
      {onCustomChange ? (
        <button
          type="button"
          aria-pressed={custom !== null}
          aria-label="Pick date range"
          title="Pick date range"
          onClick={() => {
            setDraftFrom(custom?.from ?? "");
            setDraftTo(custom ? addDays(custom.to, -1) : "");
            setPicking((v) => !v);
          }}
          className={cn(
            "inline-flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors",
            custom ? "border-primary bg-primary-soft text-primary opacity-100" : "border-border bg-surface text-muted hover:border-primary hover:text-foreground",
          )}
        >
          <CalendarDays className="size-4" aria-hidden />
        </button>
      ) : null}
    </div>
    {rangeLabel ? <p className="mt-1 text-xs text-muted">{rangeLabel}</p> : null}
    {picking && onCustomChange ? (
      <div className="absolute left-0 z-20 mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3 shadow-lg">
        <label className="text-xs text-muted">
          From
          <input type="date" value={draftFrom} max={draftTo || undefined} onChange={(e) => setDraftFrom(e.target.value)} className="mt-1 block rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-foreground" />
        </label>
        <label className="text-xs text-muted">
          To
          <input type="date" value={draftTo} min={draftFrom || undefined} onChange={(e) => setDraftTo(e.target.value)} className="mt-1 block rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-foreground" />
        </label>
        <button
          type="button"
          disabled={!draftValid}
          onClick={() => {
            onCustomChange({ from: draftFrom, to: addDays(draftTo, 1) });
            setPicking(false);
          }}
          className="rounded-md bg-primary px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          Apply
        </button>
        {custom ? (
          <button
            type="button"
            onClick={() => {
              onCustomChange(null);
              setPicking(false);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden /> Clear
          </button>
        ) : null}
      </div>
    ) : null}
    </div>
  );
}
