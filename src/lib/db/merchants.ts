import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { Merchant, TransactionRow } from "@/types";
import type { AutoMerchantRule } from "@/lib/merchants/auto-categorize";
import { DbError } from "./categories";

const PAGE = 1000;

function toMerchant(row: Record<string, unknown>): Merchant {
  return row as unknown as Merchant;
}

/** Merchants with at least 2 transactions (enforced by the merchant_summaries view). */
export async function listMerchants(supabase: AppSupabaseClient): Promise<Merchant[]> {
  const out: Merchant[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("merchant_summaries")
      .select("*")
      .order("transaction_count", { ascending: false })
      .order("merchant_name")
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load merchants.", error.code);
    out.push(...data.map(toMerchant));
    if (data.length < PAGE) break;
  }
  return out;
}

/** Merchants that currently auto-categorize; used for the import preview. */
export async function listAutoRules(supabase: AppSupabaseClient): Promise<AutoMerchantRule[]> {
  const { data, error } = await supabase
    .from("merchants")
    .select("transaction_type, normalized_name, category_id, auto_categorize")
    .eq("auto_categorize", true)
    .not("category_id", "is", null);
  if (error) throw new DbError("Could not load merchant rules.", error.code);
  return data;
}

export async function listMerchantTransactions(supabase: AppSupabaseClient, merchantId: string, limit = 50): Promise<TransactionRow[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("merchant_id", merchantId)
    .order("transaction_date", { ascending: false })
    .order("transaction_time", { ascending: false, nullsFirst: false })
    .order("id")
    .limit(limit);
  if (error) throw new DbError("Could not load the merchant's transactions.", error.code);
  return data as TransactionRow[];
}

/** Changes the merchant's category; with applyToTransactions, also all of its transactions, atomically. */
export async function updateMerchantCategory(
  supabase: AppSupabaseClient,
  merchantId: string,
  categoryId: string | null,
  applyToTransactions: boolean,
): Promise<number> {
  const { data, error } = await supabase.rpc("update_merchant_category", {
    p_merchant_id: merchantId,
    p_category_id: categoryId as string,
    p_apply_to_transactions: applyToTransactions,
  });
  if (error) {
    if (error.code === "23503") throw new DbError("The category does not match this merchant's transaction type.", error.code);
    if (error.code === "P0002") throw new DbError("This merchant no longer exists.", error.code);
    throw new DbError("Could not update the merchant.", error.code);
  }
  return data;
}

export async function setAutoCategorize(supabase: AppSupabaseClient, merchantId: string, enabled: boolean): Promise<void> {
  const { data, error } = await supabase
    .from("merchants")
    .update({ auto_categorize: enabled })
    .eq("id", merchantId)
    .select("auto_categorize")
    .single();
  if (error) {
    if (error.code === "23514") throw new DbError("Choose a category before turning on Auto Categorization.", error.code);
    throw new DbError("Could not update Auto Categorization.", error.code);
  }
  if (data.auto_categorize !== enabled) {
    throw new DbError("Choose a category before turning on Auto Categorization.");
  }
}
