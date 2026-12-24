import type { AppSupabaseClient } from "@/lib/supabase/client";
import { numericToSatang, satangToDecimalString } from "@/lib/utils/money";
import type { DateRange } from "@/lib/utils/date";
import { remainingSatang } from "@/lib/treatment/allocations";
import { DbError } from "./categories";
import { activeDrafts, createTreatment, linkTransaction, setTreatmentAcknowledged, sharedCommittedSatang } from "./treatments";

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

/**
 * Records (or replaces) the real balance on a date. Not an upsert: ON CONFLICT DO UPDATE would also
 * write user_id/account_id, which clients may not update, so the statement is rejected.
 */
export async function saveSavingsBalance(supabase: AppSupabaseClient, accountId: string, asOf: string, balanceSatang: number): Promise<void> {
  const balance = Number(satangToDecimalString(balanceSatang));
  const { data: existing, error: findError } = await supabase.from("savings_balances").select("id").eq("account_id", accountId).eq("as_of", asOf).maybeSingle();
  if (findError) fail(findError, "Could not save the balance.");
  const { error } = existing
    ? await supabase.from("savings_balances").update({ balance }).eq("id", existing.id)
    : await supabase.from("savings_balances").insert({ user_id: await currentUserId(supabase), account_id: accountId, as_of: asOf, balance });
  if (error) fail(error, "Could not save the balance.");
}

export async function deleteSavingsBalance(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("savings_balances").delete().eq("id", id);
  if (error) fail(error, "Could not delete the balance.");
}

/**
 * Records a transaction as a deposit to (EXPENSE) or withdrawal from (INCOME) a savings account:
 * the unallocated part of the transaction joins that account's own-account transfer, which keeps
 * it out of spending. One transfer treatment is kept per account and counts as accounted for.
 */
export async function assignTransactionToSavings(supabase: AppSupabaseClient, transactionId: string, transactionSatang: number, accountId: string): Promise<void> {
  const { data: account, error: accountError } = await supabase.from("savings_accounts").select("name").eq("id", accountId).single();
  if (accountError) throw new DbError("Could not load the savings account.", accountError.code);
  const { data: existing, error } = await supabase
    .from("treatments")
    .select("id")
    .eq("savings_account_id", accountId)
    .eq("is_cancelled", false)
    .order("created_at")
    .limit(1);
  if (error) throw new DbError("Could not load the savings transfer.", error.code);
  let treatmentId = existing[0]?.id;
  if (!treatmentId) {
    treatmentId = await createTreatment(supabase, { kind: "TRANSFER", title: `Savings: ${account.name}`, contactId: null, expectedSatang: null, note: "", savingsAccountId: accountId });
    await setTreatmentAcknowledged(supabase, treatmentId, true);
  }
  const others = (await activeDrafts(supabase, transactionId)).filter((d) => d.treatmentId !== treatmentId);
  const free = remainingSatang(transactionSatang, await sharedCommittedSatang(supabase, transactionId), others);
  if (free <= 0) throw new DbError("Nothing of this transaction is left to move to savings.", "23514");
  await linkTransaction(supabase, transactionId, treatmentId, free);
}

export interface SavingsFlow {
  accountId: string;
  depositedSatang: number;
  withdrawnSatang: number;
}

/** Deposits and withdrawals per savings account in a period (by transaction date). */
export async function savingsFlows(supabase: AppSupabaseClient, range: DateRange): Promise<SavingsFlow[]> {
  const { data: treatments, error } = await supabase.from("treatments").select("id, savings_account_id").not("savings_account_id", "is", null);
  if (error) throw new DbError("Could not load savings.", error.code);
  const accountOf = new Map(treatments.map((t) => [t.id, t.savings_account_id as string]));
  if (accountOf.size === 0) return [];
  const { from, to } = range;
  const { data, error: flowError } = await supabase
    .from("treatment_allocation_report")
    .select("treatment_id, transaction_type, amount")
    .in("treatment_id", [...accountOf.keys()])
    .gte("transaction_date", from)
    .lt("transaction_date", to);
  if (flowError) throw new DbError("Could not load savings.", flowError.code);
  const out = new Map<string, SavingsFlow>();
  for (const r of data) {
    const accountId = accountOf.get(r.treatment_id as string);
    if (!accountId) continue;
    const f = out.get(accountId) ?? { accountId, depositedSatang: 0, withdrawnSatang: 0 };
    if (r.transaction_type === "EXPENSE") f.depositedSatang += numericToSatang(r.amount as number);
    else f.withdrawnSatang += numericToSatang(r.amount as number);
    out.set(accountId, f);
  }
  return [...out.values()];
}
