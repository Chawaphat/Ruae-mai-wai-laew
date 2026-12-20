import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { TransactionRow, TransactionType } from "@/types";
import { DbError } from "./categories";
import { monthRange, yearRange } from "@/lib/utils/date";

const PAGE = 1000;

export interface TransactionFilters {
  year: number;
  /** 1-12, or null for the whole year */
  month: number | null;
  type: TransactionType | null;
  categoryId: string | "none" | null;
  search: string;
  /** Hides transactions linked to an active treatment of this kind, fully repaid reimbursements, or all of them. */
  hideTreatment?: "PASS_THROUGH" | "TRANSFER" | "REIMBURSEMENT" | "ALL" | null;
}

export type SortField = "transaction_date" | "amount";

export interface TransactionQuery extends TransactionFilters {
  sortField: SortField;
  ascending: boolean;
  page: number;
  pageSize: number;
}

/** from is inclusive, to is exclusive. */
function dateRange(year: number, month: number | null) {
  return month ? monthRange(year, month) : yearRange(year);
}

/** Escapes characters that are special in PostgREST ilike patterns. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** PostgREST `or` filter matching the statement text or the linked contact's name; the value is quoted so commas and parentheses are safe. */
export function descriptionOrContactFilter(text: string): string {
  const pattern = `%${escapeLike(text)}%`.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `description.ilike."${pattern}",contact_name.ilike."${pattern}"`;
}

export async function queryTransactions(
  supabase: AppSupabaseClient,
  q: TransactionQuery,
): Promise<{ rows: TransactionRow[]; total: number }> {
  const { from, to } = dateRange(q.year, q.month);
  let query = supabase
    .from("transaction_list")
    .select("*", { count: "exact" })
    .gte("transaction_date", from)
    .lt("transaction_date", to);
  if (q.type) query = query.eq("transaction_type", q.type);
  if (q.categoryId === "none") query = query.is("category_id", null);
  else if (q.categoryId) {
    // Also match transactions that hold a split part in this category.
    const { data: parts, error: partsError } = await supabase
      .from("transaction_allocations")
      .select("transaction_id")
      .eq("category_id", q.categoryId)
      .is("treatment_id", null);
    if (partsError) throw new DbError("Could not load transactions.", partsError.code);
    const ids = [...new Set(parts.map((x) => x.transaction_id))];
    query = ids.length > 0 ? query.or(`category_id.eq.${q.categoryId},id.in.(${ids.join(",")})`) : query.eq("category_id", q.categoryId);
  }
  if (q.hideTreatment === "PASS_THROUGH" || q.hideTreatment === "ALL") query = query.eq("has_pass_through", false);
  if (q.hideTreatment === "TRANSFER" || q.hideTreatment === "ALL") query = query.eq("has_transfer", false);
  if (q.hideTreatment === "REIMBURSEMENT" || q.hideTreatment === "ALL") query = query.eq("is_fully_reimbursed", false);
  const search = q.search.trim();
  if (search) query = query.or(descriptionOrContactFilter(search));

  query = query.order(q.sortField, { ascending: q.ascending });
  if (q.sortField === "transaction_date") {
    query = query.order("transaction_time", { ascending: q.ascending, nullsFirst: false });
  }
  query = query.order("id");

  const start = (q.page - 1) * q.pageSize;
  const { data, error, count } = await query.range(start, start + q.pageSize - 1);
  if (error) throw new DbError("Could not load transactions.", error.code);
  return { rows: data as unknown as TransactionRow[], total: count ?? 0 };
}

export interface SummaryRow {
  transaction_date: string;
  transaction_type: TransactionType;
  amount: number;
  category_id: string | null;
}

/** Loads all rows in a period, paging past the API's 1000-row limit. */
export async function fetchSummaryRows(
  supabase: AppSupabaseClient,
  year: number,
  month: number | null,
): Promise<SummaryRow[]> {
  const { from, to } = dateRange(year, month);
  const all: SummaryRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("transactions")
      .select("transaction_date, transaction_type, amount, category_id")
      .gte("transaction_date", from)
      .lt("transaction_date", to)
      .order("transaction_date")
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load transactions.", error.code);
    all.push(...(data as SummaryRow[]));
    if (data.length < PAGE) break;
  }
  return all;
}

export async function recentTransactions(supabase: AppSupabaseClient, limit = 8): Promise<TransactionRow[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .order("transaction_date", { ascending: false })
    .order("transaction_time", { ascending: false, nullsFirst: false })
    .order("id")
    .limit(limit);
  if (error) throw new DbError("Could not load recent transactions.", error.code);
  return data as TransactionRow[];
}

export interface ManualTransactionInput {
  date: string;
  /** HH:MM or empty */
  time: string;
  description: string;
  type: TransactionType;
  amountNumber: number;
  categoryId: string | null;
}

export async function addManualTransaction(supabase: AppSupabaseClient, input: ManualTransactionInput): Promise<string> {
  const { data, error } = await supabase.rpc("add_manual_transaction", {
    p_date: input.date,
    p_time: (input.time || null) as string,
    p_description: input.description,
    p_type: input.type,
    p_amount: input.amountNumber,
    p_category: input.categoryId as string,
  });
  if (error) {
    if (error.code === "23503") throw new DbError("The category does not match the transaction type.", error.code);
    if (error.code === "22023") throw new DbError("Enter a description, a date and an amount above zero.", error.code);
    throw new DbError("Could not add the transaction.", error.code);
  }
  return data;
}

export interface TransactionEdit {
  description: string;
  transaction_type: TransactionType;
  category_id: string | null;
}

export async function updateTransaction(supabase: AppSupabaseClient, id: string, edit: TransactionEdit): Promise<void> {
  const { error } = await supabase
    .from("transactions")
    .update({
      description: edit.description.trim(),
      transaction_type: edit.transaction_type,
      category_id: edit.category_id,
    })
    .eq("id", id);
  if (error) {
    if (error.code === "23503") throw new DbError("The category does not match the transaction type.", error.code);
    if (error.code === "23514") throw new DbError("This transaction is part of a shared expense; its type cannot be changed.", error.code);
    throw new DbError("Could not update the transaction.", error.code);
  }
}

export async function updateTransactionCategory(
  supabase: AppSupabaseClient,
  id: string,
  categoryId: string | null,
): Promise<void> {
  const { error } = await supabase.from("transactions").update({ category_id: categoryId }).eq("id", id);
  if (error) {
    if (error.code === "23503") throw new DbError("The category does not match the transaction type.", error.code);
    throw new DbError("Could not update the category.", error.code);
  }
}

export async function deleteTransaction(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("transactions").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") throw new DbError("This transaction is part of a shared expense. Delete the split first.", error.code);
    throw new DbError("Could not delete the transaction.", error.code);
  }
}

/** Existing rows in a date window, used to warn about overlapping imports. */
export async function fetchExistingInRange(
  supabase: AppSupabaseClient,
  from: string,
  to: string,
): Promise<
  { transaction_date: string; transaction_time: string | null; transaction_type: string; amount: number; balance: number | null }[]
> {
  const out: Awaited<ReturnType<typeof fetchExistingInRange>> = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("transactions")
      .select("transaction_date, transaction_time, transaction_type, amount, balance")
      .gte("transaction_date", from)
      .lte("transaction_date", to)
      .order("transaction_date")
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not check for existing transactions.", error.code);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}
