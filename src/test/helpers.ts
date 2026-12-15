import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PdfJsModule } from "@/lib/pdf/pdf-extractor";

const root = resolve(__dirname, "../..");

export const REAL_PDF_PATH = resolve(root, "test/pdf/AcctSt_Nov26-Dec26.pdf");
export const REAL_PDF_PASSWORD_PATH = resolve(root, "test/pdf/password.txt");

/** The real statement is private and git-ignored; tests that need it skip when it is absent. */
export const hasRealStatement = existsSync(REAL_PDF_PATH) && existsSync(REAL_PDF_PASSWORD_PATH);

export function readRealStatement(): { data: Uint8Array; password: string } {
  return {
    data: new Uint8Array(readFileSync(REAL_PDF_PATH)),
    password: readFileSync(REAL_PDF_PASSWORD_PATH, "utf8").trim(),
  };
}

/** pdf.js legacy build for Node (the browser build needs DOM APIs). */
export async function loadNodePdfJs(): Promise<PdfJsModule> {
  const mod = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return mod as unknown as PdfJsModule;
}
