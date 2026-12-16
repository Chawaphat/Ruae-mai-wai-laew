import type { Category, ReviewTransaction, TransactionType } from "@/types";

export function categoriesForType(categories: Category[], type: TransactionType): Category[] {
  return categories.filter((c) => c.type === type);
}

export function isCategoryCompatible(category: Category | undefined | null, type: TransactionType): boolean {
  return !category || category.type === type;
}

export interface BulkResult {
  rows: ReviewTransaction[];
  applied: number;
  /** Selected rows left unchanged because the category type does not match the row type. */
  skipped: number;
}

/**
 * Applies one category to every selected row. INCOME categories only go to INCOME rows and
 * EXPENSE categories only to EXPENSE rows; mismatched rows are skipped and counted.
 * Passing null clears the category on every selected row.
 */
export function applyBulkCategory(rows: ReviewTransaction[], category: Category | null): BulkResult {
  let applied = 0;
  let skipped = 0;
  const next = rows.map((row) => {
    if (!row.selected) return row;
    if (category && category.type !== row.type) {
      skipped += 1;
      return row;
    }
    applied += 1;
    return { ...row, categoryId: category ? category.id : null, autoCategorized: false };
  });
  return { rows: next, applied, skipped };
}

/** Sets one row's category, refusing a category of the wrong type. */
export function setRowCategory(rows: ReviewTransaction[], rowId: string, category: Category | null): ReviewTransaction[] {
  return rows.map((row) => {
    if (row.id !== rowId) return row;
    if (category && category.type !== row.type) return row;
    return { ...row, categoryId: category ? category.id : null, autoCategorized: false };
  });
}

export function selectAll(rows: ReviewTransaction[]): ReviewTransaction[] {
  return rows.map((r) => (r.selected ? r : { ...r, selected: true }));
}

export function clearSelection(rows: ReviewTransaction[]): ReviewTransaction[] {
  return rows.map((r) => (r.selected ? { ...r, selected: false } : r));
}

export function countSelected(rows: ReviewTransaction[]): number {
  return rows.filter((r) => r.selected).length;
}

export function countUncategorized(rows: ReviewTransaction[]): number {
  return rows.filter((r) => r.categoryId === null).length;
}

/** Types present among selected rows; the bulk selector uses it to know which categories make sense. */
export function selectedTypes(rows: ReviewTransaction[]): Set<TransactionType> {
  return new Set(rows.filter((r) => r.selected).map((r) => r.type));
}
