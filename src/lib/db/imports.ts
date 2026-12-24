import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { Json } from "@/types/database.types";
import type { ReviewTransaction } from "@/types";
import { satangToDecimalString } from "@/lib/utils/money";
import { DbError } from "./categories";

export class DuplicateImportError extends Error {
  constructor() {
    super("This statement has already been imported.");
    this.name = "DuplicateImportError";
  }
}

export async function findImportByHash(supabase: AppSupabaseClient, fileHash: string) {
  const { data, error } = await supabase
    .from("statement_imports")
    .select("id, file_name, created_at")
    .eq("file_hash", fileHash)
    .maybeSingle();
  if (error) throw new DbError("Could not check for duplicate imports.", error.code);
  return data;
}

export interface ImportMeta {
  fileHash: string;
  fileName: string | null;
  bankName: string | null;
  accountHolderName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
}

/** Builds the JSON payload for the import_statement RPC. Amounts are decimal strings (exact). */
export function buildImportPayload(meta: ImportMeta, rows: ReviewTransaction[]): { p_import: Json; p_transactions: Json } {
  return {
    p_import: {
      file_hash: meta.fileHash,
      file_name: meta.fileName,
      bank_name: meta.bankName,
      account_holder_name: meta.accountHolderName,
      statement_period_start: meta.periodStart,
      statement_period_end: meta.periodEnd,
    },
    p_transactions: rows.map((r) => ({
      transaction_date: r.date,
      transaction_time: r.time,
      description: r.description.trim(),
      note: r.note?.trim() || null,
      transaction_type: r.type,
      amount: satangToDecimalString(r.amountSatang),
      balance: r.balanceSatang === null ? null : satangToDecimalString(r.balanceSatang),
      category_id: r.categoryId,
    })),
  };
}

/** Saves the import and all transactions in one database transaction. */
export async function saveImport(supabase: AppSupabaseClient, meta: ImportMeta, rows: ReviewTransaction[]): Promise<string> {
  const { data, error } = await supabase.rpc("import_statement", buildImportPayload(meta, rows));
  if (error) {
    if (error.code === "23505") throw new DuplicateImportError();
    if (error.code === "23503") throw new DbError("A selected category is invalid for its transaction type.", error.code);
    throw new DbError("Could not save the import. Nothing was saved.", error.code);
  }
  return data;
}
