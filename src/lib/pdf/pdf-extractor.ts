import type { ExtractedPdf, PdfPageText, PdfTextItem } from "./parser-types";
import { normalizePdfOpenError } from "./pdf-password-handler";

/** The small slice of the pdf.js API this app uses; lets tests inject a Node build. */
export interface PdfJsTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export interface PdfJsPage {
  getViewport(params: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<{ items: Array<PdfJsTextItem | Record<string, unknown>> }>;
  cleanup?(): void;
}

export interface PdfJsDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPage>;
}

export interface PdfJsLoadingTask {
  promise: Promise<PdfJsDocument>;
  destroy(): Promise<void>;
}

export interface PdfJsModule {
  getDocument(source: { data: Uint8Array; password?: string }): PdfJsLoadingTask;
}

export type ExtractionProgress =
  | { stage: "opening" }
  | { stage: "extracting"; page: number; totalPages: number };

export interface ExtractOptions {
  /** Used only for this call; never stored. */
  password?: string;
  onProgress?: (progress: ExtractionProgress) => void;
  /** Override the pdf.js loader (tests). Defaults to the browser build. */
  loadPdfJs?: () => Promise<PdfJsModule>;
}

let browserPdfJs: Promise<PdfJsModule> | null = null;

/** Loads pdf.js in the browser only. The worker is served from /public (see scripts/copy-pdf-worker.mjs). */
export function loadBrowserPdfJs(): Promise<PdfJsModule> {
  if (!browserPdfJs) {
    browserPdfJs = import("pdfjs-dist/legacy/build/pdf.mjs").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return pdfjs as unknown as PdfJsModule;
    });
  }
  return browserPdfJs;
}

function isTextItem(item: PdfJsTextItem | Record<string, unknown>): item is PdfJsTextItem {
  return typeof (item as PdfJsTextItem).str === "string" && Array.isArray((item as PdfJsTextItem).transform);
}

/**
 * Extracts positioned text from every page, entirely in the current process.
 * Throws PdfPasswordRequiredError / PdfIncorrectPasswordError / PdfInvalidError.
 */
export async function extractPdfText(data: ArrayBuffer | Uint8Array, options: ExtractOptions = {}): Promise<ExtractedPdf> {
  const { password, onProgress, loadPdfJs = loadBrowserPdfJs } = options;
  const pdfjs = await loadPdfJs();

  // pdf.js transfers the buffer to its worker; hand it a copy so callers keep the original.
  const copy = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));

  onProgress?.({ stage: "opening" });
  const task = pdfjs.getDocument({ data: copy, ...(password ? { password } : {}) });

  let doc: PdfJsDocument;
  try {
    doc = await task.promise;
  } catch (error) {
    await task.destroy().catch(() => undefined);
    throw normalizePdfOpenError(error);
  }

  try {
    const pages: PdfPageText[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      onProgress?.({ stage: "extracting", page: pageNumber, totalPages: doc.numPages });
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const item of content.items) {
        if (!isTextItem(item) || item.str.length === 0) continue;
        items.push({
          text: item.str,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width,
          height: item.height,
        });
      }
      pages.push({ pageNumber, width: viewport.width, height: viewport.height, items });
      page.cleanup?.();
    }
    return { pageCount: doc.numPages, pages };
  } finally {
    // Destroying the loading task also releases the document and its worker resources.
    await task.destroy().catch(() => undefined);
  }
}

/** SHA-256 of the original file bytes, as lowercase hex. */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
