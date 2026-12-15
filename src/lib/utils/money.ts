/**
 * Money helpers. All arithmetic is done on integer satang (1 THB = 100 satang)
 * so no floating point error can accumulate.
 */

const MONEY_PATTERN = /^\d{1,3}(?:,\d{3})*\.\d{2}$|^\d+\.\d{2}$/;

export function isMoneyText(text: string): boolean {
  return MONEY_PATTERN.test(text.trim());
}

/** "1,899.21" -> 189921. Returns null when the text is not a valid amount. */
export function parseMoneyToSatang(text: string): number | null {
  const trimmed = text.trim();
  if (!MONEY_PATTERN.test(trimmed)) return null;
  const [whole, fraction] = trimmed.replace(/,/g, "").split(".");
  return Number(whole) * 100 + Number(fraction);
}

/** Converts a DB numeric (number or string) to integer satang. */
export function numericToSatang(value: number | string): number {
  return Math.round(Number(value) * 100);
}

/** 189921 -> "1899.21" (plain decimal string, safe to send to Postgres numeric). */
export function satangToDecimalString(satang: number): string {
  const sign = satang < 0 ? "-" : "";
  const abs = Math.abs(Math.round(satang));
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${fraction}`;
}

const thbFormatter = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatSatang(satang: number): string {
  return thbFormatter.format(satang / 100);
}

/** User-typed text ("1,234.5") -> satang, or null when invalid / not exactly representable. */
export function parseUserAmountToSatang(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
