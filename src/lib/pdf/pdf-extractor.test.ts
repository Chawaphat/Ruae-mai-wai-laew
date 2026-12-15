import { describe, expect, it, vi } from "vitest";
import { extractPdfText, sha256Hex, type PdfJsModule } from "./pdf-extractor";
import { PdfIncorrectPasswordError, PdfInvalidError, PdfPasswordRequiredError } from "./pdf-password-handler";

function fakePdfJs(behavior: (opts: { password?: string; data: Uint8Array }) => Promise<unknown> | unknown): PdfJsModule {
  return {
    getDocument: (source: { password?: string; data: Uint8Array }) => ({
      promise: Promise.resolve().then(() => behavior(source)) as never,
      destroy: vi.fn(async () => undefined),
    }),
  } as unknown as PdfJsModule;
}

const passwordError = (code: number) => Object.assign(new Error("pw"), { name: "PasswordException", code });

describe("extractPdfText (mocked pdf.js)", () => {
  it("asks for a password when none was given", async () => {
    const pdfjs = fakePdfJs(() => {
      throw passwordError(1);
    });
    await expect(extractPdfText(new Uint8Array([1]), { loadPdfJs: async () => pdfjs })).rejects.toBeInstanceOf(PdfPasswordRequiredError);
  });

  it("reports an incorrect password", async () => {
    const pdfjs = fakePdfJs(() => {
      throw passwordError(2);
    });
    await expect(extractPdfText(new Uint8Array([1]), { password: "x", loadPdfJs: async () => pdfjs })).rejects.toBeInstanceOf(
      PdfIncorrectPasswordError,
    );
  });

  it("maps other failures to an invalid PDF error", async () => {
    const pdfjs = fakePdfJs(() => {
      throw Object.assign(new Error("bad"), { name: "InvalidPDFException" });
    });
    await expect(extractPdfText(new Uint8Array([1]), { loadPdfJs: async () => pdfjs })).rejects.toBeInstanceOf(PdfInvalidError);
  });

  it("passes a copy of the bytes and the password to pdf.js, leaving the original intact", async () => {
    let received: { password?: string; data: Uint8Array } | undefined;
    const pdfjs = fakePdfJs((source) => {
      received = source;
      return {
        numPages: 1,
        getPage: async () => ({
          getViewport: () => ({ width: 100, height: 200 }),
          getTextContent: async () => ({ items: [{ str: "hi", transform: [1, 0, 0, 1, 10, 20], width: 5, height: 8 }, { type: "beginMarkedContent" }] }),
        }),
      };
    });
    const original = new Uint8Array([1, 2, 3]);
    const result = await extractPdfText(original, { password: "secret", loadPdfJs: async () => pdfjs });
    expect(received?.password).toBe("secret");
    expect(received?.data).not.toBe(original);
    expect(Array.from(original)).toEqual([1, 2, 3]);
    expect(result.pages[0].items).toEqual([{ text: "hi", x: 10, y: 20, width: 5, height: 8 }]);
  });
});

describe("sha256Hex", () => {
  it("hashes bytes deterministically", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
