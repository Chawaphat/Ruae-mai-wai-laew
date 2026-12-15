import type { Tables } from "./database.types";

export type TransactionType = "INCOME" | "EXPENSE";

export const TRANSACTION_TYPES: readonly TransactionType[] = ["INCOME", "EXPENSE"];

export type Category = Omit<Tables<"categories">, "type"> & { type: TransactionType };

export type TransactionRow = Omit<Tables<"transactions">, "transaction_type"> & {
  transaction_type: TransactionType;
};

export type StatementImportRow = Tables<"statement_imports">;

/** A transaction in the import review table (before it is saved). */
export interface ReviewTransaction {
  id: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  /** HH:MM or null */
  time: string | null;
  description: string;
  type: TransactionType;
  /** Integer satang, always > 0 */
  amountSatang: number;
  balanceSatang: number | null;
  categoryId: string | null;
  selected: boolean;
}
