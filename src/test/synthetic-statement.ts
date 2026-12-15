import type { ExtractedPdf, PdfPageText, PdfTextItem } from "@/lib/pdf/parser-types";

/**
 * SYNTHETIC FIXTURE. Fake data laid out to mimic the column geometry of an SCB savings
 * statement. It proves parser logic only; it makes no claim about real SCB PDF compatibility
 * (that is covered by the real-statement test when a private fixture is present).
 */

const item = (text: string, x: number, y: number, width = text.length * 5): PdfTextItem => ({ text, x, y, width, height: 8 });
const money = (text: string, rightEdge: number, y: number) => item(text, rightEdge - text.length * 5, y, text.length * 5);

export interface SyntheticRow {
  date: string; // "05/11/26 10:00"
  code: "X1" | "X2";
  channel?: string;
  amount: string;
  balance: string;
  description: string;
}

function tableHeader(y: number): PdfTextItem[] {
  return [
    item("Date", 30, y),
    item("Time", 60, y),
    item("Code", 95, y, 20),
    item("Channel", 125, y, 30),
    item("Debit/Credit", 210, y, 38),
    item("Balance/Baht", 326, y, 42),
    item("Description", 392, y, 50),
    item("ลูกหนี้/เจ้าหนี้", 210, y - 10, 40),
  ];
}

function rowItems(row: SyntheticRow, y: number): PdfTextItem[] {
  return [
    item(row.date, 30, y, 60),
    item(row.code, 95, y, 10),
    item(row.channel ?? "ENET", 125, y, 20),
    money(row.amount, row.code === "X2" ? 228 : 302, y),
    money(row.balance, 392, y),
    item(row.description, 392, y, 100),
  ];
}

function broughtForward(balance: string, y: number): PdfTextItem[] {
  return [item("ยอดเงินคงเหลือยกมา (BALANCE BROUGHT FORWARD)", 30, y, 200), money(balance, 392, y)];
}

function page(pageNumber: number, items: PdfTextItem[], withHeader: boolean): PdfPageText {
  const header = withHeader
    ? [
        item("THE SIAM COMMERCIAL BANK PUBLIC COMPANY LIMITED", 30, 800, 250),
        item("STATEMENT OF SAVING ACCOUNT", 30, 785, 150),
        item("ชื่อ - สกุล", 30, 760, 45),
        item("TEST USER", 90, 760, 50),
        item("เลขที่บัญชี", 300, 760, 45),
        item("000-0-00000-0", 360, 760, 70),
        item("01/11/2026 - 30/11/2026", 30, 740, 110),
      ]
    : [];
  return {
    pageNumber,
    width: 595,
    height: 842,
    items: [...header, ...tableHeader(700), ...items, item(`หน้า ${pageNumber} / 2`, 280, 20)],
  };
}

export function buildSyntheticStatement(overrides: { page2Rows?: SyntheticRow[]; debitTotal?: string } = {}): ExtractedPdf {
  const page1Rows: SyntheticRow[] = [
    { date: "05/11/26 10:00", code: "X2", amount: "100.50", balance: "899.50", description: "Coffee shop" },
    { date: "06/11/26 12:30", code: "X1", channel: "OEFS", amount: "2,000.00", balance: "2,899.50", description: "Salary" },
  ];
  const page2Rows = overrides.page2Rows ?? [
    { date: "10/11/26 09:15", code: "X2", channel: "ECOM", amount: "399.50", balance: "2,500.00", description: "Online shop" },
  ];

  const p1 = [...broughtForward("1,000.00", 680), ...page1Rows.flatMap((r, i) => rowItems(r, 660 - i * 14))];
  const p2 = [
    ...broughtForward("2,899.50", 680),
    ...page2Rows.flatMap((r, i) => rowItems(r, 660 - i * 14)),
    item("TOTAL AMOUNTS (Debit)", 30, 600, 100),
    money(overrides.debitTotal ?? "500.00", 228, 600),
    item("TOTAL AMOUNTS (Credit)", 30, 586, 100),
    money("2,000.00", 302, 586),
    item("TOTAL ITEMS", 30, 572, 60),
    item("2", 222, 572, 6),
    item("1", 296, 572, 6),
  ];
  return { pageCount: 2, pages: [page(1, p1, true), page(2, p2, false)] };
}
