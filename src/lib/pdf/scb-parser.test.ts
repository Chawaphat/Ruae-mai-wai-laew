import { describe, expect, it } from "vitest";
import { scbParser } from "./scb-parser";
import { parseStatement } from "./parser-registry";
import { UnsupportedStatementError } from "./parser-types";
import { validateStatementConsistency } from "@/lib/validation/statement-consistency";
import { buildSyntheticStatement } from "@/test/synthetic-statement";

// These use a SYNTHETIC fixture (see src/test/synthetic-statement.ts).
describe("SCB parser (synthetic fixture)", () => {
  const statement = parseStatement(buildSyntheticStatement());

  it("reads header, period and multi-page rows", () => {
    expect(statement.bankId).toBe("scb");
    expect(statement.accountHolderName).toBe("TEST USER");
    expect(statement.periodStart).toBe("2026-11-01");
    expect(statement.periodEnd).toBe("2026-11-30");
    expect(statement.openingBalanceSatang).toBe(100000);
    expect(statement.broughtForward).toHaveLength(2);
    expect(statement.transactions.map((t) => t.page)).toEqual([1, 1, 2]);
    expect(statement.issues).toEqual([]);
  });

  it("classifies debit as EXPENSE and credit as INCOME from the column", () => {
    expect(statement.transactions.map((t) => [t.description, t.type, t.amountSatang])).toEqual([
      ["Coffee shop", "EXPENSE", 10050],
      ["Salary", "INCOME", 200000],
      ["Online shop", "EXPENSE", 39950],
    ]);
    expect(statement.transactions[0].date).toBe("2026-11-05");
    expect(statement.transactions[0].time).toBe("10:00");
  });

  it("verifies balances and printed totals", () => {
    const report = validateStatementConsistency(statement);
    expect(report.status).toBe("verified");
    expect(report.closingBalanceSatang).toBe(250000);
  });

  it("flags a mismatch when the printed total is wrong", () => {
    const bad = parseStatement(buildSyntheticStatement({ debitTotal: "501.00" }));
    expect(validateStatementConsistency(bad).status).toBe("mismatch");
  });

  it("reports a wrong running balance instead of hiding it", () => {
    const bad = parseStatement(
      buildSyntheticStatement({
        page2Rows: [{ date: "10/11/26 09:15", code: "X2", amount: "399.50", balance: "2,400.00", description: "Online shop" }],
      }),
    );
    const report = validateStatementConsistency(bad);
    expect(report.status).toBe("mismatch");
    expect(report.mismatchedIds).toHaveLength(1);
  });

  it("reports unreadable rows as issues rather than dropping them", () => {
    const pdf = buildSyntheticStatement();
    pdf.pages[0].items.push({ text: "garbage line", x: 40, y: 600, width: 50, height: 8 });
    const result = scbParser.parse(pdf);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].page).toBe(1);
  });

  it("rejects non-SCB documents", () => {
    const other = { pageCount: 1, pages: [{ pageNumber: 1, width: 595, height: 842, items: [{ text: "Hello", x: 1, y: 1, width: 5, height: 5 }] }] };
    expect(() => parseStatement(other)).toThrow(UnsupportedStatementError);
  });
});

import { splitDescriptionAndNote } from "./scb-parser";

describe("splitDescriptionAndNote", () => {
  it("drops the DESC prefix and an empty note", () => {
    expect(splitDescriptionAndNote("DESC : รับโอนจาก KBANK x5454 นาย เมธาวัฒน์ พรหม NOTE : -")).toEqual({
      description: "รับโอนจาก KBANK x5454 นาย เมธาวัฒน์ พรหม",
      note: null,
    });
  });
  it("keeps a real note separately", () => {
    expect(splitDescriptionAndNote("DESC : จ่ายบิล SWENSENS (THAI) NOTE : ไอติม")).toEqual({ description: "จ่ายบิล SWENSENS (THAI)", note: "ไอติม" });
  });
  it("leaves older statement descriptions untouched", () => {
    expect(splitDescriptionAndNote("จ่ายบิล SWENSENS (THAI)")).toEqual({ description: "จ่ายบิล SWENSENS (THAI)", note: null });
  });
});
