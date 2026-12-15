/**
 * PDF password handling. The password is only ever passed as an argument for the
 * duration of a single open attempt. It is never stored, logged, or put in state
 * that outlives the attempt.
 */

export class PdfPasswordRequiredError extends Error {
  constructor() {
    super("This PDF is password protected.");
    this.name = "PdfPasswordRequiredError";
  }
}

export class PdfIncorrectPasswordError extends Error {
  constructor() {
    super("The password is incorrect.");
    this.name = "PdfIncorrectPasswordError";
  }
}

export class PdfInvalidError extends Error {
  constructor(message = "This file is not a readable PDF.") {
    super(message);
    this.name = "PdfInvalidError";
  }
}

/** pdf.js PasswordResponses: NEED_PASSWORD = 1, INCORRECT_PASSWORD = 2. */
const INCORRECT_PASSWORD = 2;

interface PdfJsErrorLike {
  name?: string;
  code?: number;
  message?: string;
}

/** Maps a pdf.js loading failure to a typed error the UI can react to. */
export function normalizePdfOpenError(error: unknown): Error {
  const e = (error ?? {}) as PdfJsErrorLike;
  if (e.name === "PasswordException") {
    return e.code === INCORRECT_PASSWORD ? new PdfIncorrectPasswordError() : new PdfPasswordRequiredError();
  }
  if (e.name === "InvalidPDFException" || e.name === "MissingPDFException" || e.name === "FormatError") {
    return new PdfInvalidError();
  }
  return error instanceof Error ? error : new PdfInvalidError(String(e.message ?? "Failed to open PDF."));
}
