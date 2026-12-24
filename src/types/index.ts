import type { Tables } from "./database.types";

export type TransactionType = "INCOME" | "EXPENSE";

export const TRANSACTION_TYPES: readonly TransactionType[] = ["INCOME", "EXPENSE"];

export type Category = Omit<Tables<"categories">, "type"> & { type: TransactionType };

export type TransactionRow = Omit<Tables<"transactions">, "transaction_type"> & {
  transaction_type: TransactionType;
  /** Only present on rows read from the transaction_list view. */
  contact_name?: string | null;
  merchant_name?: string | null;
};

/** A recurring merchant (>= 2 transactions) from the merchant_summaries view. */
export interface Merchant {
  id: string;
  user_id: string;
  transaction_type: TransactionType;
  merchant_name: string;
  normalized_name: string;
  representative_description: string;
  category_id: string | null;
  auto_categorize: boolean;
  treatment_id: string | null;
  is_hidden: boolean;
  contact_id: string | null;
  transaction_count: number;
  last_transaction_date: string | null;
}

export type StatementImportRow = Tables<"statement_imports">;

/** A transaction in the import review table (before it is saved). */
export interface ReviewTransaction {
  id: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  /** HH:MM or null */
  time: string | null;
  description: string;
  note?: string | null;
  type: TransactionType;
  /** Integer satang, always > 0 */
  amountSatang: number;
  balanceSatang: number | null;
  categoryId: string | null;
  selected: boolean;
  /** Set when the category came from a merchant with Auto Categorization ON. */
  autoCategorized?: boolean;
}
