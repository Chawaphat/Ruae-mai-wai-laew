import type { ReviewTransaction, TransactionType } from "@/types";
import { merchantKey } from "./normalize";

export interface AutoMerchantRule {
  transaction_type: string;
  normalized_name: string;
  category_id: string | null;
  auto_categorize: boolean;
}

export interface AutoCategorizeResult {
  rows: ReviewTransaction[];
  applied: number;
}

/**
 * Preview of what the import will do on the server: rows of a merchant whose Auto Categorization
 * is ON and has a category get that category. Rows that already have a category are never changed,
 * and merchants with Auto OFF are ignored. The database repeats this rule when saving.
 */
export function applyAutoCategories(rows: ReviewTransaction[], merchants: AutoMerchantRule[]): AutoCategorizeResult {
  const rules = new Map<string, string>();
  for (const m of merchants) {
    if (m.auto_categorize && m.category_id) rules.set(`${m.transaction_type as TransactionType}|${m.normalized_name}`, m.category_id);
  }
  let applied = 0;
  const out = rows.map((row) => {
    if (row.categoryId) return row;
    const categoryId = rules.get(`${row.type}|${merchantKey(row.description)}`);
    if (!categoryId) return row;
    applied++;
    return { ...row, categoryId, autoCategorized: true };
  });
  return { rows: out, applied };
}
