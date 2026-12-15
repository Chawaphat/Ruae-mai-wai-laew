"use client";

import { Select } from "@/components/ui";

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
  return (
    <div className="flex gap-2">
      <Select aria-label="Month" className="w-36" value={month ?? ""} onChange={(e) => onChange(year, e.target.value ? Number(e.target.value) : null)}>
        {allowYearOnly ? <option value="">Whole year</option> : null}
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
    </div>
  );
}
