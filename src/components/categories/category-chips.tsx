"use client";

import { CategoryIcon } from "./category-icon";
import { categoriesForType } from "@/lib/utils/bulk-categorize";
import { categoryLabel } from "@/lib/utils/category-label";
import { cn } from "@/lib/utils/cn";
import type { Category, TransactionType } from "@/types";

/**
 * One-click category picker: small tag buttons for the categories matching the transaction type.
 * Clicking the selected tag again clears the category.
 */
export function CategoryChips({
  categories,
  type,
  value,
  onChange,
  disabled,
  label,
}: {
  categories: Category[];
  type: TransactionType;
  value: string | null;
  onChange: (category: Category | null) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {categoriesForType(categories, type).map((c) => {
        const active = c.id === value;
        return (
          <button
            key={c.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={categoryLabel(c.name)}
            onClick={() => onChange(active ? null : c)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 text-xs transition-colors disabled:opacity-50",
              active ? "border-primary bg-primary-soft font-medium text-primary" : "border-border bg-surface text-muted hover:border-primary hover:text-foreground",
            )}
          >
            <span className="scale-75">
              <CategoryIcon name={c.icon} color={c.color} />
            </span>
            {c.name}
          </button>
        );
      })}
    </div>
  );
}
