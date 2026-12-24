import { describe, expect, it, vi } from "vitest";
import { buildImportPayload, DuplicateImportError, saveImport } from "./imports";
import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { ReviewTransaction } from "@/types";

const meta = { fileHash: "abc", fileName: "s.pdf", bankName: "SCB", accountHolderName: "T", periodStart: "2026-11-01", periodEnd: "2026-11-30" };
const rows: ReviewTransaction[] = [
  { id: "1", date: "2026-11-05", time: "10:00", description: " Coffee ", type: "EXPENSE", amountSatang: 10050, balanceSatang: 89950, categoryId: null, selected: false },
];

const clientReturning = (result: { data: unknown; error: { code: string; message: string } | null }) =>
  ({ rpc: vi.fn(async () => result) }) as unknown as AppSupabaseClient;

describe("import payload and duplicate handling", () => {
  it("sends exact decimal strings and the file hash", () => {
    const payload = buildImportPayload(meta, rows);
    expect(payload.p_import).toMatchObject({ file_hash: "abc", statement_period_start: "2026-11-01" });
    expect(payload.p_transactions).toEqual([
      { transaction_date: "2026-11-05", transaction_time: "10:00", description: "Coffee", note: null, transaction_type: "EXPENSE", amount: "100.50", balance: "899.50", category_id: null },
    ]);
  });
  it("returns the new import id on success", async () => {
    await expect(saveImport(clientReturning({ data: "id-1", error: null }), meta, rows)).resolves.toBe("id-1");
  });
  it("maps a unique violation on (user_id, file_hash) to DuplicateImportError", async () => {
    await expect(saveImport(clientReturning({ data: null, error: { code: "23505", message: "dup" } }), meta, rows)).rejects.toBeInstanceOf(
      DuplicateImportError,
    );
  });
  it("does not leak raw database errors", async () => {
    await expect(saveImport(clientReturning({ data: null, error: { code: "XX000", message: "secret internals" } }), meta, rows)).rejects.toThrow(
      /Nothing was saved/,
    );
  });
});
