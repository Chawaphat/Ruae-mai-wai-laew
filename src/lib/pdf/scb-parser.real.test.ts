import { describe, expect, it } from "vitest";
import { extractPdfText, sha256Hex } from "./pdf-extractor";
import { parseStatement } from "./parser-registry";
import {
  PdfIncorrectPasswordError,
  PdfPasswordRequiredError,
} from "./pdf-password-handler";
import { validateStatementConsistency } from "@/lib/validation/statement-consistency";
import { hasRealStatement, loadNodePdfJs, readRealStatement } from "@/test/helpers";

/**
 * Integration tests against a REAL SCB statement. The file and its password live in
 * test/pdf/ which is git-ignored (personal data); these tests skip when it is absent.
 */
describe.skipIf(!hasRealStatement)("real SCB statement (private fixture)", () => {
  const load = async () => {
    const { data, password } = readRealStatement();
    const pdf = await extractPdfText(data, { password, loadPdfJs: loadNodePdfJs });
    return { data, password, pdf };
  };

  it("requires a password, rejects a wrong one, and opens with the right one", async () => {
    const { data, password } = readRealStatement();
    await expect(extractPdfText(data, { loadPdfJs: loadNodePdfJs })).rejects.toBeInstanceOf(PdfPasswordRequiredError);
    await expect(extractPdfText(data, { password: "definitely-wrong", loadPdfJs: loadNodePdfJs })).rejects.toBeInstanceOf(
      PdfIncorrectPasswordError,
    );
    const pdf = await extractPdfText(data, { password, loadPdfJs: loadNodePdfJs });
    expect(pdf.pageCount).toBe(7);
    expect(pdf.pages).toHaveLength(7);
  });

  it("does not detach the caller's buffer", async () => {
    const { data, password } = readRealStatement();
    const before = data.byteLength;
    await extractPdfText(data, { password, loadPdfJs: loadNodePdfJs });
    expect(data.byteLength).toBe(before);
    expect(await sha256Hex(data)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("parses header, all pages, and reconciles with the statement's own totals", async () => {
    const { pdf } = await load();
    const statement = parseStatement(pdf);

    expect(statement.bankName).toBe("SCB");
    expect(statement.accountHolderName).toBeTruthy();
    expect(statement.periodStart).toBe("2026-11-01");
    expect(statement.periodEnd).toBe("2026-12-13");
    expect(statement.openingBalanceSatang).toBe(189921);
    expect(statement.issues).toEqual([]);

    // The bank prints 183 debit items totalling 71,929.06 and 56 credit items totalling 73,327.00.
    const expenses = statement.transactions.filter((t) => t.type === "EXPENSE");
    const incomes = statement.transactions.filter((t) => t.type === "INCOME");
    expect(expenses).toHaveLength(183);
    expect(incomes).toHaveLength(56);
    expect(expenses.reduce((s, t) => s + t.amountSatang, 0)).toBe(7192906);
    expect(incomes.reduce((s, t) => s + t.amountSatang, 0)).toBe(7332700);

    // Multi-page: rows come from every page that has a transaction table.
    const pages = [...new Set(statement.transactions.map((t) => t.page))].sort();
    expect(pages.length).toBeGreaterThanOrEqual(6);
    expect(statement.broughtForward).toHaveLength(6); // page 7 only carries the totals

    const report = validateStatementConsistency(statement);
    expect(report.checks.filter((c) => !c.ok)).toEqual([]);
    expect(report.status).toBe("verified");
  });

  it("classifies debit/credit from the statement columns and preserves descriptions", async () => {
    const { pdf } = await load();
    const statement = parseStatement(pdf);
    const first = statement.transactions[0];
    expect(first).toMatchObject({ date: "2026-11-01", time: "12:32", type: "EXPENSE", amountSatang: 9500, balanceSatang: 180421, code: "X2", channel: "ENET" });
    expect(first.description).toBe("จ่ายบิล ไก่ทอดหาดใหญ่ ซอยชมจันทร์");

    const credit = statement.transactions.find((t) => t.date === "2026-11-01" && t.time === "20:34");
    expect(credit).toMatchObject({ type: "INCOME", amountSatang: 39300, balanceSatang: 203421, code: "X1" });
    expect(credit?.description).toContain("รับโอนจาก KTB");
  });
});
