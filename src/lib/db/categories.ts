import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { Category, TransactionType } from "@/types";

export class DbError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "DbError";
  }
}

export async function listCategories(supabase: AppSupabaseClient): Promise<Category[]> {
  const { data, error } = await supabase.from("categories").select("*").order("name");
  if (error) throw new DbError("Could not load categories.", error.code);
  return data as Category[];
}

export interface CategoryInput {
  name: string;
  icon: string | null;
  color: string | null;
  /** Expense categories only: counted as a fixed monthly cost. */
  isMonthly?: boolean;
  /** Savings category: picking it asks for a savings account. */
  isSaving?: boolean;
}

function mapWriteError(error: { code?: string; message: string }): DbError {
  if (error.code === "23505") return new DbError("A category with this name already exists for this type.", error.code);
  if (error.code === "23514") return new DbError("The category values are not valid.", error.code);
  return new DbError("Could not save the category.", error.code);
}

export async function createCategory(
  supabase: AppSupabaseClient,
  userId: string,
  type: TransactionType,
  input: CategoryInput,
): Promise<Category> {
  const { data, error } = await supabase
    .from("categories")
    .insert({ user_id: userId, type, name: input.name.trim(), icon: input.icon, color: input.color, is_monthly: type === "EXPENSE" && Boolean(input.isMonthly), is_saving: Boolean(input.isSaving) })
    .select("*")
    .single();
  if (error) throw mapWriteError(error);
  return data as Category;
}

/** The type is deliberately not updatable: transactions reference (category, type) together. */
export async function updateCategory(supabase: AppSupabaseClient, id: string, input: CategoryInput): Promise<void> {
  const { error } = await supabase
    .from("categories")
    .update({ name: input.name.trim(), icon: input.icon, color: input.color, ...(input.isMonthly === undefined ? {} : { is_monthly: input.isMonthly }), ...(input.isSaving === undefined ? {} : { is_saving: input.isSaving }) })
    .eq("id", id);
  if (error) throw mapWriteError(error);
}

export async function countCategoryUsage(supabase: AppSupabaseClient, id: string): Promise<number> {
  const { count, error } = await supabase
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .eq("category_id", id);
  if (error) throw new DbError("Could not check category usage.", error.code);
  return count ?? 0;
}

/** Transactions that use the category become uncategorized (the foreign key sets category_id to NULL). */
export async function deleteCategory(supabase: AppSupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) throw new DbError("Could not delete the category.", error.code);
}
