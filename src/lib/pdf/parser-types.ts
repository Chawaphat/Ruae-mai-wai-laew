/** A single positioned text fragment from a PDF page (PDF user-space coordinates, origin bottom-left). */
export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPageText {
  pageNumber: number;
  width: number;
  height: number;
  items: PdfTextItem[];
}

export interface ExtractedPdf {
  pageCount: number;
  pages: PdfPageText[];
}

export type StatementTransactionType = "INCOME" | "EXPENSE";

/** One transaction row exactly as classified by the statement's own debit/credit columns. */
export interface ParsedStatementTransaction {
  /** Stable per-parse id (page + row index) used by the review UI. */
  id: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  /** HH:MM or null when the statement has no time for this row. */
  time: string | null;
  /** Original description exactly as printed (wrapped lines joined with one space). */
  description: string;
  /** Free-text note printed with the description by some statement formats, or null. */
  note: string | null;
  type: StatementTransactionType;
  /** Always positive, in satang. */
  amountSatang: number;
  balanceSatang: number | null;
  /** Statement transaction code, e.g. "X1" (credit) / "X2" (debit) for SCB. */
  code: string | null;
  channel: string | null;
  page: number;
}

/** A row or region that could not be turned into a transaction. Never silently dropped. */
export interface ParseIssue {
  page: number;
  message: string;
  rawText: string;
}

export interface StatementTotals {
  debitSatang: number | null;
  creditSatang: number | null;
  debitCount: number | null;
  creditCount: number | null;
}

export interface ParsedStatement {
  bankId: string;
  bankName: string;
  accountHolderName: string | null;
  accountNumber: string | null;
  /** ISO dates, or null if the period could not be read. */
  periodStart: string | null;
  periodEnd: string | null;
  openingBalanceSatang: number | null;
  /** Balance reported by each page's "balance brought forward" row, in page order (page 1 = opening balance). */
  broughtForward: { page: number; balanceSatang: number }[];
  transactions: ParsedStatementTransaction[];
  issues: ParseIssue[];
  /** Totals printed by the bank at the end of the statement, when present. */
  totals: StatementTotals | null;
}

export interface BankStatementParser {
  id: string;
  bankName: string;
  canParse(pdf: ExtractedPdf): boolean;
  parse(pdf: ExtractedPdf): ParsedStatement;
}

export class UnsupportedStatementError extends Error {
  constructor(message = "This PDF is not a supported bank statement format.") {
    super(message);
    this.name = "UnsupportedStatementError";
  }
}
