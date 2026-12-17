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

/** Points a merchant at an own-account transfer treatment (or clears it); optionally links its existing transactions. */
export async function setMerchantTreatment(
  supabase: AppSupabaseClient,
  merchantId: string,
  treatmentId: string | null,
  applyToExisting: boolean,
): Promise<number> {
  const { data, error } = await supabase.rpc("set_merchant_treatment", {
    p_merchant_id: merchantId,
    p_treatment_id: treatmentId as string,
    p_apply_to_existing: applyToExisting,
  });
  if (error) {
    if (error.code === "23514") throw new DbError(error.message || "Choose an active own-account transfer treatment.", error.code);
    if (error.code === "P0002") throw new DbError("This merchant no longer exists.", error.code);
    throw new DbError("Could not update the merchant's treatment.", error.code);
  }
  return data;
}

/** Display name only: matching uses the normalized key, so future imports keep this name. */
export async function renameMerchant(supabase: AppSupabaseClient, merchantId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new DbError("Enter a name.", "23514");
  const { error } = await supabase.from("merchants").update({ merchant_name: trimmed }).eq("id", merchantId);
  if (error) throw new DbError("Could not rename the merchant.", error.code);
}

/** Known merchants' display names, keyed "TYPE|normalized_name"; used to label rows in the import preview. */
export async function listMerchantNames(supabase: AppSupabaseClient): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const { data: contacts, error: contactError } = await supabase.from("contacts").select("id, name").limit(PAGE);
  if (contactError) throw new DbError("Could not load contacts.", contactError.code);
  const contactNames = new Map(contacts.map((c) => [c.id, c.name]));
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("merchants")
      .select("transaction_type, normalized_name, merchant_name, contact_id")
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load merchants.", error.code);
    for (const m of data) out[`${m.transaction_type}|${m.normalized_name}`] = (m.contact_id && contactNames.get(m.contact_id)) || m.merchant_name;
    if (data.length < PAGE) break;
  }
  return out;
}

/** Hidden merchants stay in the database (and keep matching and auto-categorizing); they are only left out of the list. */
export async function setMerchantHidden(supabase: AppSupabaseClient, merchantId: string, hidden: boolean): Promise<void> {
  const { error } = await supabase.from("merchants").update({ is_hidden: hidden }).eq("id", merchantId);
  if (error) throw new DbError("Could not update the merchant.", error.code);
}

/** Links a statement account (merchant) to a contact, or unlinks it with null. */
export async function setMerchantContact(supabase: AppSupabaseClient, merchantId: string, contactId: string | null): Promise<void> {
  const { error } = await supabase.from("merchants").update({ contact_id: contactId }).eq("id", merchantId);
  if (error) throw new DbError("Could not link the account to the contact.", error.code);
}

export interface ContactAccount {
  id: string;
  transaction_type: "INCOME" | "EXPENSE";
  merchant_name: string;
  representative_description: string;
  contact_id: string | null;
}

/** Every merchant, including ones with a single transaction, for linking accounts to contacts. */
export async function listAllMerchantAccounts(supabase: AppSupabaseClient): Promise<ContactAccount[]> {
  const out: ContactAccount[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("merchants")
      .select("id, transaction_type, merchant_name, representative_description, contact_id")
      .order("representative_description")
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load accounts.", error.code);
    out.push(...(data as ContactAccount[]));
    if (data.length < PAGE) break;
  }
  return out;
}

export interface UnmatchedAccount {
  transaction_type: "INCOME" | "EXPENSE";
  description: string;
  count: number;
}

/** Statement descriptions that have no merchant yet (seen fewer than 2 times), so they can still be linked to a contact. */
export async function listUnmatchedAccounts(supabase: AppSupabaseClient, search: string): Promise<UnmatchedAccount[]> {
  let query = supabase.from("transactions").select("transaction_type, description").is("merchant_id", null);
  const q = search.trim();
  if (q) query = query.ilike("description", `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const { data, error } = await query.order("transaction_date", { ascending: false }).limit(300);
  if (error) throw new DbError("Could not search statement text.", error.code);
  const groups = new Map<string, UnmatchedAccount>();
  for (const t of data) {
    const key = `${t.transaction_type}|${t.description}`;
    const g = groups.get(key);
    if (g) g.count += 1;
    else groups.set(key, { transaction_type: t.transaction_type as "INCOME" | "EXPENSE", description: t.description, count: 1 });
  }
  return [...groups.values()];
}

/** Creates the merchant on demand, links it to the contact, and attaches the matching unlinked transactions. */
export async function linkContactToDescription(supabase: AppSupabaseClient, contactId: string, type: "INCOME" | "EXPENSE", description: string): Promise<void> {
  const { error } = await supabase.rpc("link_contact_account", { p_contact_id: contactId, p_type: type, p_description: description });
  if (error) throw new DbError("Could not link the account to the contact.", error.code);
}
