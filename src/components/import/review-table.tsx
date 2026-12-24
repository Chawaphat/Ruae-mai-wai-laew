"use client";

import { useState } from "react";
import { CategoryChips } from "@/components/categories/category-chips";
import { Button, Select } from "@/components/ui";
import { applyBulkCategory, categoriesForType, clearSelection, countSelected, countUncategorized, selectAll, setRowCategory } from "@/lib/utils/bulk-categorize";
import { formatDate, formatTime } from "@/lib/utils/date";
import { formatSatang } from "@/lib/utils/money";
import { categoryLabel } from "@/lib/utils/category-label";
import { cn } from "@/lib/utils/cn";
import { merchantKey } from "@/lib/merchants/normalize";
import type { Category, ReviewTransaction } from "@/types";

interface Props {
  /** Known merchants, keyed "TYPE|normalized_name" -> display name. */
  merchantNames?: Record<string, string>;
  rows: ReviewTransaction[];
  categories: Category[];
  errors: Record<string, string[]>;
  mismatchedIds: Set<string>;
  onChange: (rows: ReviewTransaction[]) => void;
}

export function ReviewTable({ merchantNames, rows, categories, errors, mismatchedIds, onChange }: Props) {
  const [bulkId, setBulkId] = useState("");
  const [bulkNote, setBulkNote] = useState<string | null>(null);
  const selected = countSelected(rows);
  const uncategorized = countUncategorized(rows);
  const allSelected = rows.length > 0 && selected === rows.length;

  function applyBulk() {
    const category = categories.find((c) => c.id === bulkId) ?? null;
    if (bulkId && !category) return;
    const result = applyBulkCategory(rows, category);
    onChange(result.rows);
    setBulkNote(
      result.skipped > 0
        ? `Applied to ${result.applied} transaction${result.applied === 1 ? "" : "s"}. ${result.skipped} skipped because "${category?.name}" is a ${category?.type.toLowerCase()} category and they are not.`
        : `Applied to ${result.applied} transaction${result.applied === 1 ? "" : "s"}.`,
    );
  }

  function patch(id: string, change: Partial<ReviewTransaction>) {
    onChange(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3">
        <span className="text-sm font-medium" aria-live="polite">
          {selected} of {rows.length} selected
        </span>
        <span className="text-sm text-muted">· {uncategorized} uncategorized</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => onChange(selectAll(rows))} disabled={allSelected}>
            Select all
          </Button>
          <Button variant="secondary" onClick={() => onChange(clearSelection(rows))} disabled={selected === 0}>
            Clear selection
          </Button>
          <Select aria-label="Bulk category" className="w-52" value={bulkId} onChange={(e) => setBulkId(e.target.value)}>
            <option value="">No category</option>
            <optgroup label="Expense">
              {categoriesForType(categories, "EXPENSE").map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryLabel(c.name)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Income">
              {categoriesForType(categories, "INCOME").map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryLabel(c.name)}
                </option>
              ))}
            </optgroup>
          </Select>
          <Button onClick={applyBulk} disabled={selected === 0}>
            Apply to selected
          </Button>
        </div>
        {bulkNote ? <p className="w-full text-sm text-muted">{bulkNote}</p> : null}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-border bg-background text-xs uppercase text-muted">
            <tr>
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all transactions"
                  checked={allSelected}
                  onChange={() => onChange(allSelected ? clearSelection(rows) : selectAll(rows))}
                />
              </th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2">Category</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rowErrors = errors[row.id];
              const mismatch = mismatchedIds.has(row.id);
              return (
                <tr key={row.id} className={cn("border-b border-border last:border-0", row.selected && "bg-primary-soft/50")}>
                  <td className="px-3 py-2 align-top">
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.description}`}
                      checked={row.selected}
                      onChange={(e) => patch(row.id, { selected: e.target.checked })}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 align-top">
                    {formatDate(row.date)}
                    <div className="text-xs text-muted">{formatTime(row.time)}</div>
                  </td>
                  <td className="px-3 py-2 align-top">
                    <input
                      aria-label="Description"
                      className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 hover:border-border focus:border-primary focus:outline-none"
                      value={row.description}
                      onChange={(e) => patch(row.id, { description: e.target.value })}
                    />
                    {row.note ? <p className="px-1 text-xs text-muted">Note: {row.note}</p> : null}
                    {rowErrors?.map((m) => (
                      <p key={m} role="alert" className="text-xs text-danger">
                        {m}
                      </p>
                    ))}
                    {merchantNames?.[`${row.type}|${merchantKey(row.description)}`] ? (
                      <p className="text-xs text-muted">Merchant: {merchantNames[`${row.type}|${merchantKey(row.description)}`]}</p>
                    ) : null}
                    {mismatch ? <p className="text-xs text-warning">Balance does not match the statement here.</p> : null}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        row.type === "INCOME" ? "bg-primary-soft text-primary" : "bg-danger-soft text-danger",
                      )}
                    >
                      {row.type === "INCOME" ? "Income" : "Expense"}
                    </span>
                  </td>
                  <td className={cn("whitespace-nowrap px-3 py-2 text-right align-top font-medium", row.type === "INCOME" ? "text-primary" : "text-foreground")}>
                    {row.type === "INCOME" ? "+" : "−"}
                    {formatSatang(row.amountSatang)}
                  </td>
                  <td className="min-w-72 px-3 py-2 align-top">
                    <CategoryChips
                      categories={categories}
                      type={row.type}
                      value={row.categoryId}
                      label={`Category for ${row.description}`}
                      onChange={(c) => onChange(setRowCategory(rows, row.id, c))}
                    />
                    {row.autoCategorized ? <p className="mt-1 text-xs text-muted">Auto-categorized by merchant</p> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
