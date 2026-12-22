import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { Json } from "@/types/database.types";
import { numericToSatang, satangToDecimalString } from "@/lib/utils/money";
import { monthRange, yearRange } from "@/lib/utils/date";
import { toRpcPayload, type DraftAllocation } from "@/lib/treatment/allocations";
import type { AllocationReportRow } from "@/lib/treatment/cash-movement";
import type { TreatmentKind, TreatmentStatus } from "@/lib/treatment/status";
import { DbError } from "./categories";
import { friendly } from "./shared";

const PAGE = 1000;

export interface TreatmentSummary {
  id: string;
  kind: TreatmentKind;
  title: string;
  contact_id: string | null;
  contact_name: string | null;
  expected_amount: number | null;
  note: string | null;
  is_cancelled: boolean;
  /** Own-account transfers only: the user accepted it as accounted for. */
  is_acknowledged: boolean;
  created_at: string;
  updated_at: string;
  allocation_count: number;
  received_total: number;
  paid_total: number;
  /** Received and not yet spent (available to spend). */
  held_amount: number;
  /** Paid on someone's behalf and not yet received back. */
  unreimbursed_amount: number;
  /** Money in and out that are matched against each other. */
  settled_amount: number;
  /** Received beyond what was needed; needs a decision. */
  excess_amount: number;
  remaining_balance: number;
  status: TreatmentStatus;
}

export interface TreatmentInput {
  kind: TreatmentKind;
  title: string;
  contactId: string | null;
  expectedSatang: number | null;
  note: string;
  /** Own-account transfers only. */
  savingsAccountId?: string | null;
}

/** A slice of a bank transaction, with the details needed to show it. */
export interface AllocationView {
  id: string;
  transaction_id: string;
  treatment_id: string | null;
  category_id: string | null;
  amountSatang: number;
  transaction_date: string;
  transaction_type: "INCOME" | "EXPENSE";
  description: string;
  transactionSatang: number;
}

const SUMMARY_COLUMNS =
  "id, kind, title, contact_id, contact_name, expected_amount, note, is_cancelled, is_acknowledged, created_at, updated_at, allocation_count, received_total, paid_total, held_amount, unreimbursed_amount, settled_amount, excess_amount, remaining_balance, status";

/** Ids of the transfers that back savings accounts; Savings keeps them out of the Treatment screens. */
export async function savingsTreatmentIds(supabase: AppSupabaseClient): Promise<Set<string>> {
  const { data, error } = await supabase.from("treatments").select("id").not("savings_account_id", "is", null);
  if (error) throw new DbError("Could not load treatments.", error.code);
  return new Set(data.map((t) => t.id));
}

export async function listTreatments(supabase: AppSupabaseClient): Promise<TreatmentSummary[]> {
  const hidden = await savingsTreatmentIds(supabase);
  const all: TreatmentSummary[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("treatment_summaries")
      .select(SUMMARY_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load treatments.", error.code);
    all.push(...(data as unknown as TreatmentSummary[]));
    if (data.length < PAGE) break;
  }
  return all.filter((t) => !hidden.has(t.id));
}

async function currentUserId(supabase: AppSupabaseClient): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new DbError("You are signed out.", "401");
  return data.user.id;
}

export async function createTreatment(supabase: AppSupabaseClient, input: TreatmentInput): Promise<string> {
  const { data, error } = await supabase
    .from("treatments")
    .insert({
      user_id: await currentUserId(supabase),
      kind: input.kind,
      title: input.title.trim(),
      contact_id: input.contactId,
      expected_amount: input.expectedSatang ? Number(satangToDecimalString(input.expectedSatang)) : null,
      note: input.note.trim() || null,
      savings_account_id: input.kind === "TRANSFER" ? (input.savingsAccountId ?? null) : null,
    })
    .select("id")
    .single();
  if (error) throw friendly(error, "Could not create the treatment.");
  return data.id;
}

export async function updateTreatment(
  supabase: AppSupabaseClient,
  id: string,
  input: Omit<TreatmentInput, "kind">,
): Promise<void> {
  const { error } = await supabase
    .from("treatments")
    .update({
      title: input.title.trim(),
      contact_id: input.contactId,
      expected_amount: input.expectedSatang ? Number(satangToDecimalString(input.expectedSatang)) : null,
      note: input.note.trim() || null,
      ...(input.savingsAccountId !== undefined ? { savings_account_id: input.savingsAccountId } : {}),
    })
    .eq("id", id);
  if (error) throw friendly(error, "Could not update the treatment.");
}

export async function setTreatmentCancelled(supabase: AppSupabaseClient, id: string, cancelled: boolean): Promise<void> {
  const { error } = await supabase.rpc("set_treatment_cancelled", { p_treatment_id: id, p_cancelled: cancelled });
  if (error) throw friendly(error, cancelled ? "Could not cancel the treatment." : "Could not restore the treatment.");
}

/** Only possible when nothing is allocated to it; otherwise cancel it instead. */
export async function deleteTreatment(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("treatments").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") throw new DbError("This treatment still has linked transactions. Unlink them or cancel it instead.", error.code);
    throw friendly(error, "Could not delete the treatment.");
  }
}

export async function setTransactionAllocations(
  supabase: AppSupabaseClient,
  transactionId: string,
  drafts: DraftAllocation[],
): Promise<void> {
  const { error } = await supabase.rpc("set_transaction_allocations", {
    p_transaction_id: transactionId,
    p_allocations: toRpcPayload(drafts) as unknown as Json,
  });
  if (error) {
    if (error.code === "23505") throw new DbError("A treatment can only appear once per transaction.", error.code);
    throw friendly(error, "Could not save the allocations.");
  }
}

/** Money of a transaction used by Shared Expenses (other people's shares / linked repayments). */
export async function sharedCommittedSatang(supabase: AppSupabaseClient, transactionId: string): Promise<number> {
  const { data, error } = await supabase.rpc("shared_committed", { p_transaction_id: transactionId });
  if (error) throw new DbError("Could not check the transaction.", error.code);
  return numericToSatang(data ?? 0);
}

async function withTransactions(
  supabase: AppSupabaseClient,
  rows: Array<{ id: string; transaction_id: string; treatment_id: string | null; category_id: string | null; amount: number }>,
): Promise<AllocationView[]> {
  const ids = [...new Set(rows.map((r) => r.transaction_id))];
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("transactions")
    .select("id, transaction_date, transaction_type, description, amount")
    .in("id", ids);
  if (error) throw new DbError("Could not load transactions.", error.code);
  const byId = new Map(data.map((t) => [t.id, t]));
  return rows.flatMap((r) => {
    const t = byId.get(r.transaction_id);
    if (!t) return [];
    return [
      {
        id: r.id,
        transaction_id: r.transaction_id,
        treatment_id: r.treatment_id,
        category_id: r.category_id,
        amountSatang: numericToSatang(r.amount),
        transaction_date: t.transaction_date,
        transaction_type: t.transaction_type as "INCOME" | "EXPENSE",
        description: t.description,
        transactionSatang: numericToSatang(t.amount),
      },
    ];
  });
}

/** All slices of a treatment, newest transaction first. */
export async function listTreatmentAllocations(supabase: AppSupabaseClient, treatmentId: string): Promise<AllocationView[]> {
  const { data, error } = await supabase
    .from("transaction_allocations")
    .select("id, transaction_id, treatment_id, category_id, amount")
    .eq("treatment_id", treatmentId)
    .limit(PAGE);
  if (error) throw new DbError("Could not load the linked transactions.", error.code);
  const views = await withTransactions(supabase, data);
  return views.sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
}

/** Slices of the given transactions (any treatment or personal), for badges and the editor. */
export async function listAllocationsForTransactions(supabase: AppSupabaseClient, transactionIds: string[]): Promise<Array<{
  id: string;
  transaction_id: string;
  treatment_id: string | null;
  category_id: string | null;
  amountSatang: number;
}>> {
  if (transactionIds.length === 0) return [];
  const { data, error } = await supabase
    .from("transaction_allocations")
    .select("id, transaction_id, treatment_id, category_id, amount")
    .in("transaction_id", transactionIds);
  if (error) throw new DbError("Could not load treatments.", error.code);
  return data.map((r) => ({ ...r, amountSatang: numericToSatang(r.amount) }));
}

export interface AssignableTransaction {
  id: string;
  transaction_date: string;
  transaction_type: "INCOME" | "EXPENSE";
  description: string;
  amountSatang: number;
  freeSatang: number;
}

/** Recent transactions with money still free to allocate, optionally filtered by text. */
export async function listAssignableTransactions(supabase: AppSupabaseClient, search: string): Promise<AssignableTransaction[]> {
  let q = supabase
    .from("transactions")
    .select("id, transaction_date, transaction_type, description, amount")
    .order("transaction_date", { ascending: false })
    .order("id")
    .limit(200);
  const term = search.trim().replace(/[%,()]/g, " ");
  if (term) q = q.ilike("description", `%${term}%`);
  const { data, error } = await q;
  if (error) throw new DbError("Could not load transactions.", error.code);
  if (data.length === 0) return [];
  const { data: rep, error: repError } = await supabase
    .from("transaction_report")
    .select("id, transaction_type, personal_amount, gross_amount, reimbursed_amount")
    .eq("is_allocation", false)
    .in("id", data.map((t) => t.id));
  if (repError) throw new DbError("Could not load transactions.", repError.code);
  const free = new Map(
    (rep as unknown as Array<{ id: string; transaction_type: string; personal_amount: number; gross_amount: number; reimbursed_amount: number }>).map((r) => [
      r.id,
      // Income: what is neither a treatment slice nor a linked repayment. Expense: your own share not yet allocated.
      r.transaction_type === "INCOME"
        ? numericToSatang(r.gross_amount) - numericToSatang(r.reimbursed_amount)
        : numericToSatang(r.personal_amount),
    ]),
  );
  return data
    .map((t) => ({
      id: t.id,
      transaction_date: t.transaction_date,
      transaction_type: t.transaction_type as "INCOME" | "EXPENSE",
      description: t.description,
      amountSatang: numericToSatang(t.amount),
      freeSatang: free.get(t.id) ?? 0,
    }))
    .filter((t) => t.freeSatang > 0);
}

export async function fetchAllocationReport(
  supabase: AppSupabaseClient,
  year: number,
  month: number | null,
): Promise<AllocationReportRow[]> {
  const { from, to } = month ? monthRange(year, month) : yearRange(year);
  const all: AllocationReportRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("treatment_allocation_report")
      .select("transaction_type, treatment_kind, amount")
      .gte("transaction_date", from)
      .lt("transaction_date", to)
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load cash movement.", error.code);
    all.push(...(data as unknown as AllocationReportRow[]));
    if (data.length < PAGE) break;
  }
  return all;
}

/** All-time money in active treatments that is not yet matched (held or unreimbursed); acknowledged transfers are excluded. */
export async function fetchUnmatchedSatang(supabase: AppSupabaseClient): Promise<number> {
  let total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("treatment_summaries")
      .select("held_amount, unreimbursed_amount")
      .eq("is_cancelled", false)
      .eq("is_acknowledged", false)
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load treatments.", error.code);
    for (const r of data) total += numericToSatang(r.held_amount ?? 0) + numericToSatang(r.unreimbursed_amount ?? 0);
    if (data.length < PAGE) break;
  }
  return total;
}

/** Active slices of a transaction (cancelled treatments are left alone by the RPC). */
export async function activeDrafts(supabase: AppSupabaseClient, transactionId: string): Promise<DraftAllocation[]> {
  const slices = await listAllocationsForTransactions(supabase, [transactionId]);
  const treatmentIds = [...new Set(slices.flatMap((s) => (s.treatment_id ? [s.treatment_id] : [])))];
  const cancelled = new Set<string>();
  if (treatmentIds.length > 0) {
    const { data, error } = await supabase.from("treatments").select("id, is_cancelled").in("id", treatmentIds);
    if (error) throw new DbError("Could not load treatments.", error.code);
    for (const t of data) if (t.is_cancelled) cancelled.add(t.id);
  }
  return slices
    .filter((s) => !s.treatment_id || !cancelled.has(s.treatment_id))
    .map((s) => ({ treatmentId: s.treatment_id, categoryId: s.category_id, amountSatang: s.amountSatang }));
}

/** Adds or replaces this treatment's slice of a transaction, keeping its other slices. */
export async function linkTransaction(
  supabase: AppSupabaseClient,
  transactionId: string,
  treatmentId: string,
  amountSatang: number,
): Promise<void> {
  const drafts = (await activeDrafts(supabase, transactionId)).filter((d) => d.treatmentId !== treatmentId);
  await setTransactionAllocations(supabase, transactionId, [...drafts, { treatmentId, categoryId: null, amountSatang }]);
}

/** Removes this treatment's slice of a transaction, keeping its other slices. */
export async function unlinkTransaction(supabase: AppSupabaseClient, transactionId: string, treatmentId: string): Promise<void> {
  const drafts = (await activeDrafts(supabase, transactionId)).filter((d) => d.treatmentId !== treatmentId);
  await setTransactionAllocations(supabase, transactionId, drafts);
}

export interface TransactionTreatmentTag {
  treatmentId: string;
  kind: TreatmentKind;
  title: string;
  amountSatang: number;
  /** Savings deposit/withdrawal: shown as Savings, not as a treatment. */
  isSavings: boolean;
}

/** Active treatment slices per transaction, for badges in the transactions list. */
export async function treatmentTagsFor(supabase: AppSupabaseClient, transactionIds: string[]): Promise<Map<string, TransactionTreatmentTag[]>> {
  const out = new Map<string, TransactionTreatmentTag[]>();
  const slices = (await listAllocationsForTransactions(supabase, transactionIds)).filter((s) => s.treatment_id);
  const ids = [...new Set(slices.map((s) => s.treatment_id as string))];
  if (ids.length === 0) return out;
  const { data, error } = await supabase.from("treatments").select("id, kind, title, is_cancelled, savings_account_id").in("id", ids);
  if (error) throw new DbError("Could not load treatments.", error.code);
  const byId = new Map(data.filter((t) => !t.is_cancelled).map((t) => [t.id, t]));
  for (const s of slices) {
    const t = byId.get(s.treatment_id as string);
    if (!t) continue;
    const list = out.get(s.transaction_id) ?? [];
    list.push({ treatmentId: t.id, kind: t.kind as TreatmentKind, title: t.title, amountSatang: s.amountSatang, isSavings: t.savings_account_id !== null });
    out.set(s.transaction_id, list);
  }
  return out;
}

export interface CategorySlice {
  categoryId: string | null;
  amountSatang: number;
}

/** Personal slices that carry their own category, per transaction (for the "split by category" chips). */
export async function categorySlicesFor(supabase: AppSupabaseClient, transactionIds: string[]): Promise<Map<string, CategorySlice[]>> {
  const out = new Map<string, CategorySlice[]>();
  for (const s of await listAllocationsForTransactions(supabase, transactionIds)) {
    if (s.treatment_id) continue;
    const list = out.get(s.transaction_id) ?? [];
    list.push({ categoryId: s.category_id, amountSatang: s.amountSatang });
    out.set(s.transaction_id, list);
  }
  return out;
}

/** Own-account transfers only: accept the transfer as accounted for (COMPLETED), or reopen it. */
export async function setTreatmentAcknowledged(supabase: AppSupabaseClient, id: string, acknowledged: boolean): Promise<void> {
  const { error } = await supabase.from("treatments").update({ is_acknowledged: acknowledged }).eq("id", id);
  if (error) {
    if (error.code === "23514") throw new DbError("Only own-account transfers can be marked as completed.", error.code);
    throw friendly(error, "Could not update the treatment.");
  }
}

export async function getTreatmentSavingsAccount(supabase: AppSupabaseClient, id: string): Promise<string | null> {
  const { data, error } = await supabase.from("treatments").select("savings_account_id").eq("id", id).maybeSingle();
  if (error) throw friendly(error, "Could not load the treatment.");
  return data?.savings_account_id ?? null;
}
