import { isValidIsoDate } from "@/lib/utils/date";
import { isMoneyText, parseMoneyToSatang } from "@/lib/utils/money";
import type {
  BankStatementParser,
  ExtractedPdf,
  ParseIssue,
  ParsedStatement,
  ParsedStatementTransaction,
  PdfPageText,
  PdfTextItem,
  StatementTotals,
} from "./parser-types";

/**
 * SCB "Statement of Saving Account" parser.
 *
 * The statement is a table. Instead of trusting text order, rows are rebuilt from
 * text coordinates: items are grouped into lines by Y, and the debit / credit /
 * balance columns are located from the printed column headers on every page
 * (amounts are right-aligned, so the right edge of an amount identifies its column).
 */

const LINE_TOLERANCE = 2.5;
const DATE_TIME_RE = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})(?:\s+(\d{2}):(\d{2}))?$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;
const PERIOD_RE = /(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/;
const INTEGER_RE = /^\d+$/;

interface Line {
  y: number;
  items: PdfTextItem[];
}

interface Columns {
  codeX: number;
  channelX: number;
  debitHeaderX: number;
  debitHeaderRight: number;
  balanceHeaderX: number;
  /** Anything non-numeric starting at or beyond this X is description text. */
  descriptionX: number;
  tableTopY: number;
}

const right = (item: PdfTextItem) => item.x + item.width;
const compact = (text: string) => text.replace(/\s+/g, "");
const lineText = (line: Line) => line.items.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim();

function groupLines(items: PdfTextItem[]): Line[] {
  const sorted = items.filter((i) => i.text.trim().length > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const current = lines[lines.length - 1];
    if (current && Math.abs(current.y - item.y) <= LINE_TOLERANCE) current.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines;
}

function findColumns(lines: Line[]): Columns | null {
  const headerLine = lines.find((l) => l.items.some((i) => i.text === "Debit/Credit") && l.items.some((i) => i.text === "Balance/Baht"));
  if (!headerLine) return null;
  const find = (text: string) => headerLine.items.find((i) => i.text === text);
  const code = find("Code");
  const channel = find("Channel");
  const debit = find("Debit/Credit");
  const balance = find("Balance/Baht");
  if (!code || !channel || !debit || !balance) return null;

  // The Thai header row sits directly below the English one; data starts below both.
  const thaiHeader = lines.find((l) => l.y < headerLine.y && l.items.some((i) => compact(i.text).includes("ลูกหนี้/เจ้าหนี้")));
  return {
    codeX: code.x,
    channelX: channel.x,
    debitHeaderX: debit.x,
    debitHeaderRight: right(debit),
    balanceHeaderX: balance.x,
    descriptionX: right(balance) + 20,
    tableTopY: Math.min(headerLine.y, thaiHeader?.y ?? headerLine.y),
  };
}

type MoneyColumn = "debit" | "credit" | "balance";

function moneyColumn(item: PdfTextItem, cols: Columns): MoneyColumn {
  const edge = right(item);
  if (edge >= cols.balanceHeaderX) return "balance";
  return edge <= cols.debitHeaderRight + 10 ? "debit" : "credit";
}

function isMoneyItem(item: PdfTextItem, cols: Columns): boolean {
  return item.x < cols.descriptionX && isMoneyText(item.text);
}

function isFooterLine(text: string): boolean {
  const t = compact(text);
  return t.includes("auto-generated") || t.includes("เอกสารฉบับนี้ออกโดยระบบอัตโนมัติ") || /^หน้า\d+\/\d+$/.test(t);
}

interface PeriodInfo {
  startIso: string;
  endIso: string;
  /** [rawYear, ceYear] pairs used to resolve 2-digit transaction years. */
  years: Array<[number, number]>;
}

function toCeYear(year: number): number {
  return year > 2400 ? year - 543 : year;
}

function parsePeriod(lines: Line[]): PeriodInfo | null {
  for (const line of lines) {
    const m = PERIOD_RE.exec(lineText(line));
    if (!m) continue;
    const [, d1, m1, y1, d2, m2, y2] = m;
    const startYear = toCeYear(Number(y1));
    const endYear = toCeYear(Number(y2));
    const startIso = `${startYear}-${m1}-${d1}`;
    const endIso = `${endYear}-${m2}-${d2}`;
    if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) return null;
    return { startIso, endIso, years: [[Number(y1), startYear], [Number(y2), endYear]] };
  }
  return null;
}

function resolveYear(raw: string, period: PeriodInfo | null): number | null {
  if (raw.length === 4) return toCeYear(Number(raw));
  if (!period) return null;
  const yy = Number(raw);
  for (const [rawYear, ceYear] of period.years) {
    if (rawYear % 100 === yy) return ceYear;
  }
  return null;
}

function findLabelValue(lines: Line[], labels: string[], maxValueX?: number): string | null {
  for (const line of lines) {
    const label = line.items.find((i) => labels.includes(compact(i.text)));
    if (!label) continue;
    const value = line.items.filter((i) => i !== label && i.x >= right(label) - 1 && (maxValueX === undefined || i.x < maxValueX));
    if (value.length > 0) return value.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim();
  }
  // Labels can sit a few units above/below their value: look at the closest following line.
  for (let idx = 0; idx < lines.length; idx++) {
    const label = lines[idx].items.find((i) => labels.includes(compact(i.text)));
    if (!label) continue;
    for (const candidate of lines.slice(idx + 1, idx + 3)) {
      if (Math.abs(candidate.y - label.y) > 6) continue;
      const value = candidate.items.filter((i) => i.x >= right(label) - 1 && (maxValueX === undefined || i.x < maxValueX));
      if (value.length > 0) return value.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim();
    }
  }
  return null;
}

interface PageResult {
  transactions: ParsedStatementTransaction[];
  issues: ParseIssue[];
  broughtForward: number | null;
  totals: Partial<StatementTotals>;
}

function parsePage(page: PdfPageText, period: PeriodInfo | null, lines: Line[], cols: Columns): PageResult {
  const result: PageResult = { transactions: [], issues: [], broughtForward: null, totals: {} };
  const issue = (message: string, line: Line) => result.issues.push({ page: page.pageNumber, message, rawText: lineText(line) });
  let rowIndex = 0;
  let previous: ParsedStatementTransaction | null = null;

  const dataLines = lines.filter((l) => l.y < cols.tableTopY - 1);
  for (const line of dataLines) {
    const text = lineText(line);
    if (isFooterLine(text)) {
      previous = null;
      continue;
    }

    const compactText = compact(text);
    const moneyItems = line.items.filter((i) => isMoneyItem(i, cols));

    if (compactText.includes("BALANCEBROUGHTFORWARD") || compactText.includes("ยอดเงินคงเหลือยกมา")) {
      const balanceItem = moneyItems.find((i) => moneyColumn(i, cols) === "balance");
      const value = balanceItem ? parseMoneyToSatang(balanceItem.text) : null;
      if (value === null) issue("Could not read the brought-forward balance", line);
      else result.broughtForward = value;
      previous = null;
      continue;
    }

    if (compactText.startsWith("TOTALAMOUNTS(Debit)") || compactText.startsWith("TOTALAMOUNTS(Credit)")) {
      const value = moneyItems.length === 1 ? parseMoneyToSatang(moneyItems[0].text) : null;
      if (value === null) issue("Could not read a statement total", line);
      else if (compactText.startsWith("TOTALAMOUNTS(Debit)")) result.totals.debitSatang = value;
      else result.totals.creditSatang = value;
      previous = null;
      continue;
    }

    if (compactText.startsWith("TOTALITEMS")) {
      const counts = line.items.filter((i) => i.x < cols.descriptionX && INTEGER_RE.test(i.text.trim()));
      for (const c of counts) {
        if (moneyColumn(c, cols) === "debit") result.totals.debitCount = Number(c.text);
        else result.totals.creditCount = Number(c.text);
      }
      if (counts.length === 0) issue("Could not read statement item counts", line);
      previous = null;
      continue;
    }

    const first = line.items[0];
    const dateMatch = DATE_TIME_RE.exec(first.text.trim());
    if (!dateMatch) {
      const onlyDescription = line.items.every((i) => i.x >= cols.descriptionX && !isMoneyItem(i, cols));
      if (onlyDescription && previous) {
        previous.description = `${previous.description} ${text}`.trim();
      } else {
        issue("Unrecognized line in the transaction table", line);
        previous = null;
      }
      continue;
    }

    rowIndex += 1;
    const [, dd, mm, yearRaw, hh, min] = dateMatch;
    const year = resolveYear(yearRaw, period);
    const iso = year === null ? null : `${year}-${mm}-${dd}`;
    if (iso === null || !isValidIsoDate(iso)) {
      issue("Could not determine a valid transaction date", line);
      previous = null;
      continue;
    }

    let time: string | null = hh ? `${hh}:${min}` : null;
    let code: string | null = null;
    let channel: string | null = null;
    const descriptionParts: string[] = [];
    let debit: number | null = null;
    let credit: number | null = null;
    let balance: number | null = null;
    let malformed: string | null = null;

    for (const item of line.items.slice(1)) {
      const value = item.text.trim();
      if (isMoneyItem(item, cols)) {
        const amount = parseMoneyToSatang(value);
        if (amount === null) malformed = `Invalid amount "${value}"`;
        else {
          const column = moneyColumn(item, cols);
          const existing = column === "debit" ? debit : column === "credit" ? credit : balance;
          if (existing !== null) malformed = `More than one ${column} value`;
          else if (column === "debit") debit = amount;
          else if (column === "credit") credit = amount;
          else balance = amount;
        }
      } else if (item.x >= cols.descriptionX) {
        descriptionParts.push(item.text);
      } else if (!time && TIME_RE.test(value) && item.x < cols.codeX - 6) {
        time = value;
      } else if (item.x >= cols.codeX - 6 && item.x < cols.channelX - 6) {
        code = code ? `${code} ${value}` : value;
      } else if (item.x >= cols.channelX - 6 && item.x < cols.debitHeaderX - 10) {
        channel = channel ? `${channel} ${value}` : value;
      } else {
        malformed = `Unexpected text "${value}" in the table`;
      }
    }

    if (malformed) {
      issue(malformed, line);
      previous = null;
      continue;
    }
    if ((debit === null) === (credit === null)) {
      issue(debit === null ? "Row has neither a debit nor a credit amount" : "Row has both a debit and a credit amount", line);
      previous = null;
      continue;
    }

    const amount = (debit ?? credit) as number;
    const transaction: ParsedStatementTransaction = {
      id: `p${page.pageNumber}-r${rowIndex}`,
      date: iso,
      time,
      description: descriptionParts.join(" ").replace(/\s+/g, " ").trim(),
      note: null,
      type: debit !== null ? "EXPENSE" : "INCOME",
      amountSatang: amount,
      balanceSatang: balance,
      code,
      channel,
      page: page.pageNumber,
    };
    result.transactions.push(transaction);
    previous = transaction;
  }
  for (const t of result.transactions) Object.assign(t, splitDescriptionAndNote(t.description));
  return result;
}

/**
 * Newer statements print "DESC : <description> NOTE : <note>" (a note of "-" means none).
 * Only the description is used for merchant matching, so the note is kept separately.
 */
export function splitDescriptionAndNote(text: string): { description: string; note: string | null } {
  const m = /^DESC\s*:\s*([\s\S]*?)\s*(?:NOTE\s*:\s*([\s\S]*))?$/.exec(text);
  if (!m) return { description: text, note: null };
  const note = (m[2] ?? "").trim();
  return { description: m[1].trim(), note: note === "" || /^[-–]+$/.test(note) ? null : note };
}

function extractHeader(pdf: ExtractedPdf): Pick<ParsedStatement, "accountHolderName" | "accountNumber"> & { period: PeriodInfo | null } {
  for (const page of pdf.pages) {
    const lines = groupLines(page.items);
    const cols = findColumns(lines);
    const headerLines = cols ? lines.filter((l) => l.y >= cols.tableTopY) : lines;
    const period = parsePeriod(headerLines);
    const accountLabel = headerLines.flatMap((l) => l.items).find((i) => ["เลขที่บัญชี", "AccountNo."].includes(compact(i.text)));
    const maxValueX = accountLabel ? accountLabel.x - 5 : undefined;
    const holder = findLabelValue(headerLines, ["ชื่อ-สกุล"], maxValueX);
    const accountNumber = findLabelValue(headerLines, ["เลขที่บัญชี"]);
    if (holder || period || accountNumber) {
      return { accountHolderName: holder, accountNumber, period };
    }
  }
  return { accountHolderName: null, accountNumber: null, period: null };
}

export const scbParser: BankStatementParser = {
  id: "scb-savings",
  bankName: "SCB",

  canParse(pdf) {
    const text = compact(pdf.pages.flatMap((p) => p.items.map((i) => i.text)).join(""));
    const isScb = text.includes("THESIAMCOMMERCIALBANK") || text.includes("ธนาคารไทยพาณิชย์");
    return isScb && text.includes("STATEMENTOFSAVINGACCOUNT");
  },

  parse(pdf) {
    const header = extractHeader(pdf);
    const transactions: ParsedStatementTransaction[] = [];
    const issues: ParseIssue[] = [];
    const broughtForward: ParsedStatement["broughtForward"] = [];
    const totals: StatementTotals = { debitSatang: null, creditSatang: null, debitCount: null, creditCount: null };
    let sawTotals = false;

    for (const page of pdf.pages) {
      const lines = groupLines(page.items);
      const cols = findColumns(lines);
      if (!cols) {
        issues.push({ page: page.pageNumber, message: "Transaction table header not found on this page", rawText: "" });
        continue;
      }
      const result = parsePage(page, header.period, lines, cols);
      transactions.push(...result.transactions);
      issues.push(...result.issues);
      if (result.broughtForward !== null) broughtForward.push({ page: page.pageNumber, balanceSatang: result.broughtForward });
      for (const key of ["debitSatang", "creditSatang", "debitCount", "creditCount"] as const) {
        const value = result.totals[key];
        if (value !== undefined) {
          totals[key] = value;
          sawTotals = true;
        }
      }
    }

    return {
      bankId: "scb",
      bankName: "SCB",
      accountHolderName: header.accountHolderName,
      accountNumber: header.accountNumber,
      periodStart: header.period?.startIso ?? null,
      periodEnd: header.period?.endIso ?? null,
      openingBalanceSatang: broughtForward[0]?.balanceSatang ?? null,
      broughtForward,
      transactions,
      issues,
      totals: sawTotals ? totals : null,
    };
  },
};
