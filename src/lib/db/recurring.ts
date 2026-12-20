import type { AppSupabaseClient } from "@/lib/supabase/client";
import { numericToSatang, satangToDecimalString } from "@/lib/utils/money";
import { DbError } from "./categories";

export interface PlanShare {
  contactId: string;
  monthlyShareSatang: number;
}

export interface RecurringPlan {
  id: string;
  name: string;
  categoryId: string | null;
  monthlySatang: number;
  totalSatang: number | null;
  totalMonths: number | null;
  startDate: string;
  note: string | null;
  isActive: boolean;
  shares: PlanShare[];
}

export interface PlanInput {
  id: string | null;
  name: string;
  categoryId: string | null;
  monthlySatang: number;
  totalSatang: number | null;
  totalMonths: number | null;
  startDate: string;
  note: string;
  isActive: boolean;
  shares: PlanShare[];
}

export async function listRecurringPlans(supabase: AppSupabaseClient): Promise<RecurringPlan[]> {
  const [plans, shares] = await Promise.all([
    supabase.from("recurring_plans").select("*").order("start_date").order("id"),
    supabase.from("recurring_plan_shares").select("plan_id, contact_id, monthly_share"),
  ]);
  if (plans.error) throw new DbError("Could not load monthly plans.", plans.error.code);
  if (shares.error) throw new DbError("Could not load plan shares.", shares.error.code);
  return plans.data.map((p) => ({
    id: p.id,
    name: p.name,
    categoryId: p.category_id,
    monthlySatang: numericToSatang(p.monthly_amount),
    totalSatang: p.total_amount === null ? null : numericToSatang(p.total_amount),
    totalMonths: p.total_months,
    startDate: p.start_date,
    note: p.note,
    isActive: p.is_active,
    shares: shares.data.filter((s) => s.plan_id === p.id).map((s) => ({ contactId: s.contact_id, monthlyShareSatang: numericToSatang(s.monthly_share) })),
  }));
}

export async function saveRecurringPlan(supabase: AppSupabaseClient, input: PlanInput): Promise<void> {
  const { error } = await supabase.rpc("save_recurring_plan", {
    p_id: input.id as string,
    p_name: input.name,
    p_category_id: input.categoryId as string,
    p_monthly: Number(satangToDecimalString(input.monthlySatang)),
    p_total: (input.totalSatang === null ? null : Number(satangToDecimalString(input.totalSatang))) as number,
    p_months: input.totalMonths as number,
    p_start: input.startDate,
    p_note: input.note,
    p_active: input.isActive,
    p_shares: input.shares.map((s) => ({ contact_id: s.contactId, monthly_share: Number(satangToDecimalString(s.monthlyShareSatang)) })),
  });
  if (error) {
    if (error.code === "23514") throw new DbError(error.message.startsWith("Friend") ? error.message : "The plan values are not valid.", error.code);
    throw new DbError("Could not save the plan.", error.code);
  }
}

export async function deleteRecurringPlan(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("recurring_plans").delete().eq("id", id);
  if (error) throw new DbError("Could not delete the plan.", error.code);
}

export interface PlanPayment {
  id: string;
  planId: string;
  transactionId: string;
  /** First day of the month the payment is for. */
  period: string;
  amountSatang: number;
}

export async function listPlanPayments(supabase: AppSupabaseClient, filter: { planId?: string; transactionIds?: string[]; fromPeriod?: string; toPeriod?: string } = {}): Promise<PlanPayment[]> {
  if (filter.transactionIds && filter.transactionIds.length === 0) return [];
  let q = supabase.from("recurring_plan_payments").select("id, plan_id, transaction_id, period, amount").order("period");
  if (filter.planId) q = q.eq("plan_id", filter.planId);
  if (filter.transactionIds) q = q.in("transaction_id", filter.transactionIds);
  if (filter.fromPeriod) q = q.gte("period", filter.fromPeriod);
  if (filter.toPeriod) q = q.lte("period", filter.toPeriod);
  const { data, error } = await q;
  if (error) throw new DbError("Could not load plan payments.", error.code);
  return data.map((p) => ({ id: p.id, planId: p.plan_id, transactionId: p.transaction_id, period: p.period, amountSatang: numericToSatang(p.amount) }));
}

export async function linkPlanPayment(supabase: AppSupabaseClient, input: { planId: string; transactionId: string; amountSatang: number; period: string | null }): Promise<void> {
  const { error } = await supabase.rpc("link_plan_payment", {
    p_plan: input.planId,
    p_transaction: input.transactionId,
    p_amount: Number(satangToDecimalString(input.amountSatang)),
    p_period: input.period as string,
  });
  if (error) {
    if (error.code === "23514") throw new DbError(error.message.startsWith("Linked") ? "The linked amounts exceed the transaction amount." : "Only expense transactions can pay a plan.", error.code);
    throw new DbError("Could not link the payment.", error.code);
  }
}

export async function unlinkPlanPayment(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("recurring_plan_payments").delete().eq("id", id);
  if (error) throw new DbError("Could not remove the link.", error.code);
}

export interface PaymentTransaction {
  id: string;
  description: string;
  date: string;
  amountSatang: number;
}

export async function transactionsByIds(supabase: AppSupabaseClient, ids: string[]): Promise<Map<string, PaymentTransaction>> {
  const out = new Map<string, PaymentTransaction>();
  if (ids.length === 0) return out;
  const { data, error } = await supabase.from("transactions").select("id, description, transaction_date, amount").in("id", ids);
  if (error) throw new DbError("Could not load transactions.", error.code);
  for (const t of data) out.set(t.id, { id: t.id, description: t.description, date: t.transaction_date, amountSatang: numericToSatang(t.amount) });
  return out;
}
