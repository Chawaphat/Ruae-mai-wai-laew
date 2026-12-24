"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FileUp } from "lucide-react";
import { Alert, Button, Card, Input, Spinner } from "@/components/ui";
import { ReviewTable } from "./review-table";
import { useCategories } from "@/hooks/use-categories";
import { useUser } from "@/hooks/use-user-id";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { extractPdfText, sha256Hex, type ExtractionProgress } from "@/lib/pdf/pdf-extractor";
import { PdfIncorrectPasswordError, PdfInvalidError, PdfPasswordRequiredError } from "@/lib/pdf/pdf-password-handler";
import { parseStatement } from "@/lib/pdf/parser-registry";
import { UnsupportedStatementError, type ParsedStatement } from "@/lib/pdf/parser-types";
import { validateStatementConsistency, type ConsistencyReport } from "@/lib/validation/statement-consistency";
import { validateReviewRows } from "@/lib/validation/import-validation";
import { splitNewTransactions } from "@/lib/utils/duplicates";
import { fetchExistingInRange } from "@/lib/db/transactions";
import { listAutoRules, listMerchantNames } from "@/lib/db/merchants";
import { applyAutoCategories } from "@/lib/merchants/auto-categorize";
import { DuplicateImportError, findImportByHash, saveImport } from "@/lib/db/imports";
import { formatDate } from "@/lib/utils/date";
import { formatSatang } from "@/lib/utils/money";
import { countSelected } from "@/lib/utils/bulk-categorize";
import type { ReviewTransaction } from "@/types";

const MAX_FILE_BYTES = 20 * 1024 * 1024;

type Stage =
  | { name: "idle" }
  | { name: "password"; incorrect: boolean }
  | { name: "parsing"; label: string }
  | { name: "review" }
  | { name: "saving" }
  | { name: "done"; count: number };

interface Loaded {
  fileName: string;
  fileHash: string;
  statement: ParsedStatement;
  consistency: ConsistencyReport;
  /** Rows in the PDF that were already imported earlier and are left out. */
  skippedCount: number;
  /** Rows that got a category from a merchant with Auto Categorization ON. */
  autoCount: number;
}

export function ImportFlow() {
  const user = useUser();
  const { categories, error: categoriesError } = useCategories();
  const fileData = useRef<{ bytes: ArrayBuffer; name: string } | null>(null);
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [rows, setRows] = useState<ReviewTransaction[]>([]);
  const [merchantNames, setMerchantNames] = useState<Record<string, string>>({});
  const [acknowledged, setAcknowledged] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, string[]>>({});

  const reset = useCallback(() => {
    fileData.current = null;
    setStage({ name: "idle" });
    setError(null);
    setPassword("");
    setLoaded(null);
    setRows([]);
    setAcknowledged(false);
    setRowErrors({});
  }, []);

  async function process(pwd?: string) {
    const file = fileData.current;
    if (!file) return;
    setError(null);
    setStage({ name: "parsing", label: "Opening PDF" });
    try {
      const pdf = await extractPdfText(file.bytes, {
        password: pwd,
        onProgress: (p: ExtractionProgress) =>
          setStage({ name: "parsing", label: p.stage === "opening" ? "Opening PDF" : `Reading page ${p.page} of ${p.totalPages}` }),
      });
      setPassword("");
      setStage({ name: "parsing", label: "Parsing transactions" });
      const statement = parseStatement(pdf);
      if (statement.transactions.length === 0) {
        throw new Error("No transactions were found in this statement.");
      }
      const consistency = validateStatementConsistency(statement);
      const supabase = getSupabaseBrowserClient();
      const fileHash = await sha256Hex(file.bytes);

      setStage({ name: "parsing", label: "Checking for duplicates" });
      const existingImport = await findImportByHash(supabase, fileHash);
      if (existingImport) {
        throw new DuplicateImportError();
      }
      const dates = statement.transactions.map((t) => t.date).sort();
      const existing = await fetchExistingInRange(supabase, dates[0], dates[dates.length - 1]);
      const split = splitNewTransactions(statement.transactions, existing);
      const fresh = split.fresh;
      const skippedCount = split.duplicates.length;
      if (fresh.length === 0) {
        throw new Error("All transactions in this statement have already been imported. There is nothing new to add.");
      }

      const rules = await listAutoRules(supabase);
      setMerchantNames(await listMerchantNames(supabase).catch(() => ({})));
      const auto = applyAutoCategories(
        fresh.map((t) => ({
          id: t.id,
          date: t.date,
          time: t.time,
          description: t.description,
          note: t.note,
          type: t.type,
          amountSatang: t.amountSatang,
          balanceSatang: t.balanceSatang,
          categoryId: null,
          selected: false,
        })),
        rules,
      );
      setLoaded({ fileName: file.name, fileHash, statement, consistency, skippedCount, autoCount: auto.applied });
      setRows(auto.rows);
      setAcknowledged(false);
      setStage({ name: "review" });
    } catch (e) {
      if (e instanceof PdfPasswordRequiredError) {
        setStage({ name: "password", incorrect: false });
      } else if (e instanceof PdfIncorrectPasswordError) {
        setPassword("");
        setStage({ name: "password", incorrect: true });
      } else if (e instanceof PdfInvalidError) {
        setError("This file could not be read as a PDF.");
        setStage({ name: "idle" });
      } else if (e instanceof UnsupportedStatementError) {
        setError("This PDF is not a supported statement format. Only SCB savings statements are supported for now.");
        setStage({ name: "idle" });
      } else if (e instanceof DuplicateImportError) {
        setError("This statement has already been imported. Nothing was changed.");
        setStage({ name: "idle" });
      } else {
        setError(e instanceof Error ? e.message : "Something went wrong while reading the statement.");
        setStage({ name: "idle" });
      }
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Please choose a PDF file.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("This file is too large (limit 20 MB).");
      return;
    }
    fileData.current = { bytes: await file.arrayBuffer(), name: file.name };
    await process();
  }

  const validation = useMemo(() => validateReviewRows(rows, categories), [rows, categories]);
  const mismatched = useMemo(() => new Set(loaded?.consistency.mismatchedIds ?? []), [loaded]);
  const needsAck = Boolean(loaded && (loaded.statement.issues.length > 0 || loaded.consistency.status !== "verified"));

  async function confirm() {
    if (!loaded || !user) return;
    setRowErrors(validation.errors);
    if (!validation.valid) {
      setError("Fix the highlighted rows before importing.");
      return;
    }
    setError(null);
    setStage({ name: "saving" });
    try {
      await saveImport(
        getSupabaseBrowserClient(),
        {
          fileHash: loaded.fileHash,
          fileName: loaded.fileName,
          bankName: loaded.statement.bankName,
          accountHolderName: loaded.statement.accountHolderName,
          periodStart: loaded.statement.periodStart,
          periodEnd: loaded.statement.periodEnd,
        },
        rows,
      );
      fileData.current = null;
      setStage({ name: "done", count: rows.length });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the import.");
      setStage({ name: "review" });
    }
  }

  if (stage.name === "done") {
    return (
      <Card className="space-y-4">
        <Alert tone="success">Imported {stage.count} transactions.</Alert>
        <div className="flex gap-2">
          <Link href="/transactions" className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-hover">
            View transactions
          </Link>
          <Button variant="secondary" onClick={reset}>
            Import another
          </Button>
        </div>
      </Card>
    );
  }

  if (stage.name === "review" || stage.name === "saving") {
    if (!loaded) return null;
    const { statement, consistency } = loaded;
    return (
      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Info label="Bank" value={statement.bankName} />
            <Info label="Account holder" value={statement.accountHolderName ?? "—"} />
            <Info
              label="Period"
              value={statement.periodStart && statement.periodEnd ? `${formatDate(statement.periodStart)} – ${formatDate(statement.periodEnd)}` : "—"}
            />
            <Info label="New transactions" value={`${rows.length} of ${statement.transactions.length}`} />
          </div>
          {consistency.status === "verified" ? (
            <Alert tone="success">
              Verified: every running balance and the statement totals match
              {consistency.closingBalanceSatang !== null ? ` (closing balance ${formatSatang(consistency.closingBalanceSatang)})` : ""}.
            </Alert>
          ) : (
            <Alert tone="warning">
              <p className="font-medium">
                {consistency.status === "mismatch" ? "The parsed data does not fully match the statement." : "The statement could not be fully verified."}
              </p>
              <ul className="mt-1 list-disc pl-5">
                {consistency.checks
                  .filter((c) => !c.ok)
                  .map((c) => (
                    <li key={c.label}>
                      {c.label}
                      {c.detail ? `: ${c.detail}` : ""}
                    </li>
                  ))}
              </ul>
            </Alert>
          )}
          {statement.issues.length > 0 ? (
            <Alert tone="warning">
              <p className="font-medium">{statement.issues.length} line(s) could not be read and were not included:</p>
              <ul className="mt-1 list-disc pl-5">
                {statement.issues.slice(0, 10).map((i, idx) => (
                  <li key={idx}>
                    Page {i.page}: {i.message} — <span className="font-mono text-xs">{i.rawText}</span>
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
          {loaded.skippedCount > 0 ? (
            <Alert tone="info">
              {loaded.skippedCount} transactions in this statement were already imported earlier, so they are left out. Only the{" "}
              {rows.length} new ones are shown.
            </Alert>
          ) : null}
          {loaded.autoCount > 0 ? (
            <Alert tone="info">
              {loaded.autoCount} transactions were categorized automatically by merchants with Auto Categorization ON. You can change
              them below.
            </Alert>
          ) : null}
          {needsAck ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />I reviewed the warnings above and want to import anyway
            </label>
          ) : null}
        </Card>

        {categoriesError ? <Alert tone="danger">{categoriesError}</Alert> : null}
        {rowErrors._ ? <Alert tone="danger">{rowErrors._[0]}</Alert> : null}

        <ReviewTable merchantNames={merchantNames} rows={rows} categories={categories} errors={rowErrors} mismatchedIds={mismatched} onChange={setRows} />

        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={confirm} disabled={stage.name === "saving" || (needsAck && !acknowledged) || !user}>
            {stage.name === "saving" ? "Importing…" : `Confirm import (${rows.length})`}
          </Button>
          <Button variant="secondary" onClick={reset} disabled={stage.name === "saving"}>
            Cancel
          </Button>
          <span className="text-sm text-muted">{countSelected(rows)} selected · nothing is saved until you confirm</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {stage.name === "parsing" ? (
        <Card>
          <Spinner label={stage.label} />
        </Card>
      ) : stage.name === "password" ? (
        <Card className="max-w-md space-y-3">
          <h2 className="font-medium">This PDF is password protected</h2>
          {stage.incorrect ? <Alert tone="danger">Incorrect password. Please try again.</Alert> : null}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (password) void process(password);
            }}
          >
            <Input
              type="password"
              aria-label="PDF password"
              autoComplete="off"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={!password}>
                Unlock
              </Button>
              <Button variant="secondary" onClick={reset}>
                Cancel
              </Button>
            </div>
          </form>
          <p className="text-xs text-muted">The password is used only in this browser to open the file and is never stored.</p>
        </Card>
      ) : (
        <Card>
          <label className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed border-border px-6 py-12 text-center hover:border-primary">
            <FileUp className="size-8 text-primary" aria-hidden />
            <span className="font-medium">Choose a bank statement PDF</span>
            <span className="text-sm text-muted">Supported: SCB savings account statements</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </Card>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase text-muted">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}
