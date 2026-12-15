import { z } from "zod";
import { isValidIsoDate } from "@/lib/utils/date";
import type { Category, ReviewTransaction } from "@/types";

/** numeric(14,2) holds up to 999,999,999,999.99 */
export const MAX_AMOUNT_SATANG = 99_999_999_999_999;

export const reviewTransactionSchema = z.object({
  id: z.string().min(1),
  date: z.string().refine(isValidIsoDate, "Invalid date"),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM")
    .nullable(),
  description: z.string().trim().min(1, "Description is required").max(500, "Description is too long"),
  type: z.enum(["INCOME", "EXPENSE"]),
  amountSatang: z
    .number()
    .int("Amount must be a whole number of satang")
    .positive("Amount must be greater than 0")
    .max(MAX_AMOUNT_SATANG, "Amount is too large"),
  balanceSatang: z.number().int().max(MAX_AMOUNT_SATANG).min(-MAX_AMOUNT_SATANG).nullable(),
  categoryId: z.string().uuid().nullable(),
  selected: z.boolean(),
});

export type RowErrors = Record<string, string[]>;

export interface ReviewValidation {
  valid: boolean;
  errors: RowErrors;
}

/** Validates every review row before saving, including category/type agreement. */
export function validateReviewRows(rows: ReviewTransaction[], categories: Category[]): ReviewValidation {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const errors: RowErrors = {};
  const add = (id: string, message: string) => {
    (errors[id] ??= []).push(message);
  };

  if (rows.length === 0) {
    return { valid: false, errors: { _: ["There are no transactions to import."] } };
  }

  for (const row of rows) {
    const result = reviewTransactionSchema.safeParse(row);
    if (!result.success) {
      for (const issue of result.error.issues) add(row.id, issue.message);
    }
    if (row.categoryId) {
      const category = byId.get(row.categoryId);
      if (!category) add(row.id, "Selected category no longer exists");
      else if (category.type !== row.type) add(row.id, `Category "${category.name}" is ${category.type}, but the transaction is ${row.type}`);
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
