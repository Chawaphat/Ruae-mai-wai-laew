import type { AppSupabaseClient } from "@/lib/supabase/client";
import { DbError } from "./categories";

export async function getProfile(supabase: AppSupabaseClient) {
  const { data, error } = await supabase.from("profiles").select("id, display_name").maybeSingle();
  if (error) throw new DbError("Could not load your profile.", error.code);
  return data;
}

export async function updateDisplayName(supabase: AppSupabaseClient, id: string, displayName: string): Promise<void> {
  const { error } = await supabase.from("profiles").update({ display_name: displayName.trim() || null }).eq("id", id);
  if (error) throw new DbError("Could not update your profile.", error.code);
}
