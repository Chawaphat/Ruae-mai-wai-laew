import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { getSupabaseConfig } from "./config";

export type AppSupabaseClient = SupabaseClient<Database>;

let client: AppSupabaseClient | null = null;

/** Browser client (singleton). Uses the publishable key; every query is subject to RLS. */
export function getSupabaseBrowserClient(): AppSupabaseClient {
  if (!client) {
    const { url, publishableKey } = getSupabaseConfig();
    client = createBrowserClient<Database>(url, publishableKey);
  }
  return client;
}
