import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { Json } from "@/types/database.types";
import type { TransactionRow } from "@/types";
import { numericToSatang, satangToDecimalString } from "@/lib/utils/money";
import { monthRange, yearRange } from "@/lib/utils/date";
import type { ReportRow } from "@/lib/shared/report";
import { DbError } from "./categories";

const PAGE = 1000;

export interface Contact {
  id: string;
  name: string;
  note: string | null;
  is_archived: boolean;
  created_at: string;
}

export interface ContactBalance {
  contact_id: string;
  expense_count: number;
  total_owed: number;
  total_paid: number;
  outstanding: number;
}

export type SharedStatus = "PENDING" | "PARTIAL" | "SETTLED";

export interface SharedExpenseSummary {
  id: string;
  transaction_id: string;
  title: string;
  total_amount: number;
  split_method: "EQUAL" | "CUSTOM";
  expense_date: string;
  note: string | null;
  personal_share: number;
  external_total: number;
  repaid_total: number;
  outstanding: number;
  participant_count: number;
  status: SharedStatus;
}

export interface SplitBalance {
  split_id: string;
  shared_expense_id: string;
  contact_id: string | null;
  participant_name_snapshot: string;
  is_owner: boolean;
  share_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: "OWNER" | "PAID" | "PARTIAL" | "UNPAID";
}

export interface Settlement {
  id: string;
  expense_split_id: string;
  transaction_id: string | null;
  amount: number;
  settled_on: string;
  note: string | null;
}

export interface SplitParticipantInput {
  contactId: string | null;
  isOwner: boolean;
  shareSatang: number;
}

/** Maps Postgres errors raised by the shared-expense rules to readable messages. */
export function friendly(error: { code?: string; message?: string }, fallback: string): DbError {
  const msg = error.message ?? "";
  if (error.code === "23514" || error.code === "22023" || error.code === "23503" || error.code === "P0002") {
    return new DbError(msg || fallback, error.code);
  }
  if (error.code === "23505") return new DbError("This already exists.", error.code);
  return new DbError(fallback, error.code);
}

function dateRange(year: number, month: number | null) {
  return month ? monthRange(year, month) : yearRange(year);
}

// ----------------------------------------------------------------- contacts
export async function listContacts(supabase: AppSupabaseClient): Promise<Contact[]> {
  const { data, error } = await supabase
    .from("contacts")
    .select("id, name, note, is_archived, created_at")
    .order("name")
    .limit(PAGE);
  if (error) throw new DbError("Could not load contacts.", error.code);
  return data;
}

export async function createContact(supabase: AppSupabaseClient, name: string, note: string): Promise<Contact> {
  const { data, error } = await supabase
    .from("contacts")
    .insert({ name: name.trim(), note: note.trim() || null, user_id: (await currentUserId(supabase)) })
    .select("id, name, note, is_archived, created_at")
    .single();
  if (error) {
    if (error.code === "23505") throw new DbError("A contact with this name already exists (it may be archived).", error.code);
    throw new DbError("Could not add the contact.", error.code);
  }
  return data;
}

export async function updateContact(
  supabase: AppSupabaseClient,
  id: string,
  patch: { name?: string; note?: string | null; is_archived?: boolean },
): Promise<void> {
  const { error } = await supabase
    .from("contacts")
    .update({ ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) })
    .eq("id", id);
  if (error) {
    if (error.code === "23505") throw new DbError("Another contact already has this name.", error.code);
    throw new DbError("Could not update the contact.", error.code);
  }
}

export async function listContactBalances(supabase: AppSupabaseClient): Promise<Map<string, ContactBalance>> {
  const { data, error } = await supabase.from("contact_balances").select("*").limit(PAGE);
  if (error) throw new DbError("Could not load balances.", error.code);
  return new Map((data as unknown as ContactBalance[]).map((b) => [b.contact_id, b]));
}

async function currentUserId(supabase: AppSupabaseClient): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new DbError("You are signed out.", "401");
  return data.user.id;
}

// ----------------------------------------------------------- shared expenses
export async function saveSharedExpense(
  supabase: AppSupabaseClient,
  input: { transactionId: string; title: string; note: string; method: "EQUAL" | "CUSTOM"; participants: SplitParticipantInput[] },
): Promise<string> {
  const participants: Json = input.participants.map((p) =>
    p.isOwner
      ? { is_owner: true, share_amount: Number(satangToDecimalString(p.shareSatang)) }
      : { contact_id: p.contactId, share_amount: Number(satangToDecimalString(p.shareSatang)) },
  );
  const { data, error } = await supabase.rpc("save_shared_expense", {
    p_transaction_id: input.transactionId,
    p_title: input.title,
    p_note: input.note,
    p_split_method: input.method,
    p_participants: participants,
  });
  if (error) throw friendly(error, "Could not save the split.");
  return data;
}

export async function deleteSharedExpense(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.rpc("delete_shared_expense", { p_shared_expense_id: id });
  if (error) throw friendly(error, "Could not delete the split.");
}

export async function listSharedSummaries(supabase: AppSupabaseClient): Promise<SharedExpenseSummary[]> {
  const out: SharedExpenseSummary[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("shared_expense_summaries")
      .select("*")
      .order("expense_date", { ascending: false })
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load shared expenses.", error.code);
    out.push(...(data as unknown as SharedExpenseSummary[]));
    if (data.length < PAGE) break;
  }
  return out;
}

/** Maps transaction id -> shared expense id for the given transactions. */
export async function sharedExpenseIdsFor(supabase: AppSupabaseClient, transactionIds: string[]): Promise<Map<string, string>> {
  if (transactionIds.length === 0) return new Map();
  const { data, error } = await supabase.from("shared_expenses").select("id, transaction_id").in("transaction_id", transactionIds);
  if (error) throw new DbError("Could not load shared expenses.", error.code);
  return new Map(data.map((r) => [r.transaction_id, r.id]));
}

/** Income transaction ids that are (partly) used as repayments. */
export async function linkedIncomeAmounts(supabase: AppSupabaseClient, transactionIds: string[]): Promise<Map<string, number>> {
  if (transactionIds.length === 0) return new Map();
  const { data, error } = await supabase.from("transaction_report").select("id, reimbursed_amount").in("id", transactionIds).gt("reimbursed_amount", 0);
  if (error) throw new DbError("Could not load repayment links.", error.code);
  return new Map((data as Array<{ id: string; reimbursed_amount: number }>).map((r) => [r.id, numericToSatang(r.reimbursed_amount)]));
}

/** Money of each incoming transaction already used by repayments or treatments. */
async function usedIncomeAmounts(supabase: AppSupabaseClient, transactionIds: string[]): Promise<Map<string, number>> {
  if (transactionIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("transaction_report")
    .select("id, amount, gross_amount, reimbursed_amount")
    .eq("is_allocation", false)
    .in("id", transactionIds);
  if (error) throw new DbError("Could not load repayment links.", error.code);
  return new Map(
    (data as unknown as Array<{ id: string; amount: number; gross_amount: number; reimbursed_amount: number }>).map((r) => [
      r.id,
      numericToSatang(r.amount) - numericToSatang(r.gross_amount) + numericToSatang(r.reimbursed_amount),
    ]),
  );
}

export async function getSharedExpense(
  supabase: AppSupabaseClient,
  id: string,
): Promise<{ summary: SharedExpenseSummary; splits: SplitBalance[]; settlements: Settlement[] }> {
  const [summary, splits] = await Promise.all([
    supabase.from("shared_expense_summaries").select("*").eq("id", id).single(),
    supabase.from("expense_split_balances").select("*").eq("shared_expense_id", id).order("is_owner", { ascending: false }).order("participant_name_snapshot"),
  ]);
  if (summary.error) throw new DbError("Could not load the shared expense.", summary.error.code);
  if (splits.error) throw new DbError("Could not load participants.", splits.error.code);
  const splitRows = splits.data as unknown as SplitBalance[];
  const ids = splitRows.map((s) => s.split_id);
  const settlements = await supabase
    .from("expense_settlements")
    .select("id, expense_split_id, transaction_id, amount, settled_on, note")
    .in("expense_split_id", ids)
    .order("settled_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (settlements.error) throw new DbError("Could not load repayments.", settlements.error.code);
  return { summary: summary.data as unknown as SharedExpenseSummary, splits: splitRows, settlements: settlements.data };
}

// --------------------------------------------------------------- settlements
export async function addSettlement(
  supabase: AppSupabaseClient,
  input: { splitId: string; amountSatang: number; settledOn: string; note: string; transactionId?: string | null },
): Promise<void> {
  const { error } = await supabase.from("expense_settlements").insert({
    user_id: await currentUserId(supabase),
    expense_split_id: input.splitId,
    amount: Number(satangToDecimalString(input.amountSatang)),
    settled_on: input.settledOn,
    note: input.note.trim() || null,
    transaction_id: input.transactionId ?? null,
  });
  if (error) throw friendly(error, "Could not record the repayment.");
}

/** Links (or, with null, unlinks) a repayment to an incoming bank transaction. */
export async function linkSettlement(supabase: AppSupabaseClient, settlementId: string, transactionId: string | null): Promise<void> {
  const { error } = await supabase.from("expense_settlements").update({ transaction_id: transactionId }).eq("id", settlementId);
  if (error) throw friendly(error, "Could not update the link.");
}

export async function deleteSettlement(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("expense_settlements").delete().eq("id", id);
  if (error) throw new DbError("Could not delete the repayment.", error.code);
}

export interface LinkableIncome extends TransactionRow {
  availableSatang: number;
}

/** Recent incoming transactions that still have unallocated money. */
export async function listLinkableIncome(supabase: AppSupabaseClient): Promise<LinkableIncome[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("transaction_type", "INCOME")
    .order("transaction_date", { ascending: false })
    .order("id")
    .limit(300);
  if (error) throw new DbError("Could not load incoming transactions.", error.code);
  const rows = data as TransactionRow[];
  const used = await usedIncomeAmounts(supabase, rows.map((r) => r.id));
  return rows
    .map((r) => ({ ...r, availableSatang: numericToSatang(r.amount) - (used.get(r.id) ?? 0) }))
    .filter((r) => r.availableSatang > 0);
}

export interface OpenSplit extends SplitBalance {
  title: string;
  expense_date: string;
}

/** Participants (not you) who still owe something, newest expense first. */
export async function listOpenSplits(supabase: AppSupabaseClient): Promise<OpenSplit[]> {
  const { data, error } = await supabase
    .from("expense_split_balances")
    .select("*")
    .eq("is_owner", false)
    .gt("remaining_amount", 0)
    .limit(PAGE);
  if (error) throw new DbError("Could not load open balances.", error.code);
  const splits = data as unknown as SplitBalance[];
  if (splits.length === 0) return [];
  const expenses = await supabase
    .from("shared_expenses")
    .select("id, title, expense_date")
    .in("id", [...new Set(splits.map((s) => s.shared_expense_id))]);
  if (expenses.error) throw new DbError("Could not load shared expenses.", expenses.error.code);
  const byId = new Map(expenses.data.map((e) => [e.id, e]));
  return splits
    .map((s) => ({ ...s, title: byId.get(s.shared_expense_id)?.title ?? "", expense_date: byId.get(s.shared_expense_id)?.expense_date ?? "" }))
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
}

// ------------------------------------------------------------------ reporting
export async function fetchReportRows(supabase: AppSupabaseClient, year: number, month: number | null): Promise<ReportRow[]> {
  const { from, to } = dateRange(year, month);
  const all: ReportRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("transaction_report")
      .select("transaction_date, transaction_type, amount, category_id, personal_amount, reimbursed_amount, gross_amount, is_allocation")
      .gte("transaction_date", from)
      .lt("transaction_date", to)
      .order("transaction_date")
      .order("id")
      .order("is_allocation")
      .order("category_id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load the report.", error.code);
    all.push(...(data as unknown as ReportRow[]));
    if (data.length < PAGE) break;
  }
  return all;
}

export async function fetchSettlements(
  supabase: AppSupabaseClient,
  year: number,
  month: number | null,
): Promise<Array<{ amount: number; settled_on: string }>> {
  const { from, to } = dateRange(year, month);
  const all: Array<{ amount: number; settled_on: string }> = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("expense_settlements")
      .select("amount, settled_on")
      .gte("settled_on", from)
      .lt("settled_on", to)
      .order("settled_on")
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load repayments.", error.code);
    all.push(...data);
    if (data.length < PAGE) break;
  }
  return all;
}

/** All-time amount still owed to you (not limited to the selected period). */
export async function fetchOutstandingSatang(supabase: AppSupabaseClient): Promise<number> {
  let total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from("expense_split_balances")
      .select("remaining_amount")
      .eq("is_owner", false)
      .gt("remaining_amount", 0)
      .order("split_id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new DbError("Could not load outstanding balances.", error.code);
    for (const r of data) total += numericToSatang(r.remaining_amount as number);
    if (data.length < PAGE) break;
  }
  return total;
}
