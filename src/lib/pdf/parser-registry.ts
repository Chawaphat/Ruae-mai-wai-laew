import type { BankStatementParser, ExtractedPdf, ParsedStatement } from "./parser-types";
import { UnsupportedStatementError } from "./parser-types";
import { scbParser } from "./scb-parser";

/** Add new bank parsers here; the first whose canParse() matches wins. */
export const statementParsers: BankStatementParser[] = [scbParser];

export function parseStatement(pdf: ExtractedPdf, parsers: BankStatementParser[] = statementParsers): ParsedStatement {
  const parser = parsers.find((p) => p.canParse(pdf));
  if (!parser) {
    throw new UnsupportedStatementError(
      pdf.pages.every((p) => p.items.length === 0)
        ? "No selectable text was found in this PDF (it may be a scanned image)."
        : "This PDF is not a supported bank statement. Currently supported: SCB Savings Account Statement.",
    );
  }
  return parser.parse(pdf);
}
