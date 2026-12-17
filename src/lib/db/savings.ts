import type { AppSupabaseClient } from "@/lib/supabase/client";
import { numericToSatang, satangToDecimalString } from "@/lib/utils/money";
import { DbError } from "./categories";

export interface SavingsAccount {
  id: string;
  name: string;
  note: string | null;
  is_archived: boolean;
  depositedSatang: number;
  withdrawnSatang: number;
  estimatedSatang: number;
  snapshotSatang: number | null;
  snapshotDate: string | null;
}

export interface SavingsBalance {
  id: string;
  as_of: string;
  balanceSatang: number;
}

async function currentUserId(supabase: AppSupabaseClient): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new DbError("You are signed out.", "401");
  return data.user.id;
}

function fail(error: { code?: string }, fallback: string): never {
  if (error.code === "23505") throw new DbError("An account with this name (or a balance for this date) already exists.", error.code);
  throw new DbError(fallback, error.code);
}

export async function listSavingsAccounts(supabase: AppSupabaseClient): Promise<SavingsAccount[]> {
  const { data, error } = await supabase.from("savings_account_summaries").select("*").order("created_at").order("id");
  if (error) throw new DbError("Could not load savings accounts.", error.code);
  return data.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    note: r.note,
    is_archived: Boolean(r.is_archived),
    depositedSatang: numericToSatang(r.deposited ?? 0),
    withdrawnSatang: numericToSatang(r.withdrawn ?? 0),
    estimatedSatang: numericToSatang(r.estimated_balance ?? 0),
    snapshotSatang: r.snapshot_balance === null ? null : numericToSatang(r.snapshot_balance),
    snapshotDate: r.snapshot_date,
  }));
}

export async function createSavingsAccount(supabase: AppSupabaseClient, name: string, note: string): Promise<void> {
  const { error } = await supabase.from("savings_accounts").insert({ user_id: await currentUserId(supabase), name: name.trim(), note: note.trim() || null });
  if (error) fail(error, "Could not create the account.");
}

export async function updateSavingsAccount(
  supabase: AppSupabaseClient,
  id: string,
  patch: { name?: string; note?: string | null; is_archived?: boolean },
): Promise<void> {
  const { error } = await supabase.from("savings_accounts").update({ ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) }).eq("id", id);
  if (error) fail(error, "Could not update the account.");
}

export async function listSavingsBalances(supabase: AppSupabaseClient, accountId: string): Promise<SavingsBalance[]> {
  const { data, error } = await supabase.from("savings_balances").select("id, as_of, balance").eq("account_id", accountId).order("as_of", { ascending: false }).limit(24);
  if (error) throw new DbError("Could not load balances.", error.code);
  return data.map((b) => ({ id: b.id, as_of: b.as_of, balanceSatang: numericToSatang(b.balance) }));
}

/** Records (or replaces) the real balance on a date. */
export async function saveSavingsBalance(supabase: AppSupabaseClient, accountId: string, asOf: string, balanceSatang: number): Promise<void> {
  const { error } = await supabase
    .from("savings_balances")
    .upsert(
      { user_id: await currentUserId(supabase), account_id: accountId, as_of: asOf, balance: Number(satangToDecimalString(balanceSatang)) },
      { onConflict: "account_id,as_of" },
    );
  if (error) fail(error, "Could not save the balance.");
}

export async function deleteSavingsBalance(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("savings_balances").delete().eq("id", id);
  if (error) fail(error, "Could not delete the balance.");
}
