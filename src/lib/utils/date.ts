const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const monthFormatter = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-11-01" -> "01 Nov 2026". Date-only strings are treated as calendar dates (no timezone shift). */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return dateFormatter.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatMonth(year: number, month: number): string {
  return monthFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
}

export function formatTime(time: string | null): string {
  return time ? time.slice(0, 5) : "";
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** First day (inclusive) and first day of the next month (exclusive) as ISO dates. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return {
    from: `${year}-${pad2(month)}-01`,
    to: `${nextYear}-${pad2(nextMonth)}-01`,
  };
}

export function yearRange(year: number): { from: string; to: string } {
  return { from: `${year}-01-01`, to: `${year + 1}-01-01` };
}

export interface DateRange {
  from: string;
  to: string;
}

export const DEFAULT_CYCLE_START_DAY = 25;

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * A pay-cycle "month" is named after the month it ends in: with start day 25, January is 25 Dec to 24 Jan
 * (to is exclusive, i.e. 25 Jan). Start day 1 is the plain calendar month.
 */
export function cycleRange(year: number, month: number, startDay: number): DateRange {
  if (startDay <= 1) return monthRange(year, month);
  const prev = shiftMonth(year, month, -1);
  return { from: `${prev.year}-${pad2(prev.month)}-${pad2(startDay)}`, to: `${year}-${pad2(month)}-${pad2(startDay)}` };
}

/** January to December cycles of a year: from the first cycle's start to the last cycle's end. */
export function cycleYearRange(year: number, startDay: number): DateRange {
  if (startDay <= 1) return yearRange(year);
  return { from: cycleRange(year, 1, startDay).from, to: cycleRange(year, 12, startDay).to };
}

export function periodRange(year: number, month: number | null, startDay: number): DateRange {
  return month ? cycleRange(year, month, startDay) : cycleYearRange(year, startDay);
}

/** The cycle (named by its end month) a date falls in. */
export function cycleMonthOf(isoDate: string, startDay: number): { year: number; month: number } {
  const [y, m, d] = isoDate.split("-").map(Number);
  return startDay > 1 && d >= startDay ? shiftMonth(y, m, 1) : { year: y, month: m };
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const dayMonthFormatter = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/** "25 December → 24 January": the last day is inclusive (the range's exclusive end minus a day). */
export function formatRangeLabel(range: DateRange): string {
  const toDay = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return dayMonthFormatter.format(new Date(Date.UTC(y, m - 1, d)));
  };
  const last = addDays(range.to, -1);
  const sameYear = range.from.slice(0, 4) === last.slice(0, 4);
  return `${toDay(range.from)}${sameYear ? "" : ` ${range.from.slice(0, 4)}`} → ${toDay(last)} ${last.slice(0, 4)}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
