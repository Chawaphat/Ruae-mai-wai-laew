/**
 * Merchant matching key. Must stay identical to public.merchant_key() in the database
 * (supabase/migrations/*_merchants_and_auto_categorization.sql), which links transactions.
 *
 * Deliberately conservative: only Unicode form, surrounding/repeated whitespace and letter case
 * are normalised. Account digits, branch numbers and names are kept, so different recipients or
 * branches never collapse into one merchant. To widen matching later, change this function and
 * the SQL function together (and re-run refresh_merchants).
 */
export function merchantKey(description: string | null | undefined): string {
  return (description ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}
