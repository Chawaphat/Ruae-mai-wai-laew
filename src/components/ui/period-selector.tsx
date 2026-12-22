"use client";

import { CalendarRange } from "lucide-react";
import { Select } from "@/components/ui";
import { cn } from "@/lib/utils/cn";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function PeriodSelector({
  year,
  month,
  allowYearOnly = true,
  onChange,
}: {
  year: number;
  month: number | null;
  allowYearOnly?: boolean;
  onChange: (year: number, month: number | null) => void;
}) {
  const current = new Date().getFullYear();
  const years = Array.from({ length: 8 }, (_, i) => current + 1 - i);
  if (!years.includes(year)) years.push(year);
  const currentMonth = new Date().getMonth() + 1;
  return (
    <div className="flex items-center gap-2">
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
    </div>
  );
}
