"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Dialog, InlineDialogs } from "@/components/ui/dialog";
import { LinkIncomeDialog } from "@/components/shared/link-income-dialog";
import { SplitDialog } from "@/components/shared/split-dialog";
import { SetTreatmentDialog } from "@/components/treatment/set-treatment-dialog";
import { cn } from "@/lib/utils/cn";
import { numericToSatang } from "@/lib/utils/money";
import type { TransactionRow } from "@/types";

export type ToolTab = "split" | "category" | "treatment";

/** One place for the special actions of a transaction, as tabs. */
export function TransactionToolsDialog({
  transaction,
  initialTab,
  sharedExpenseId,
  linkedSatang,
  onClose,
  onSaved,
}: {
  transaction: TransactionRow;
  initialTab: ToolTab;
  sharedExpenseId: string | null;
  linkedSatang: number;
  onClose: () => void;
  onSaved: (result?: { baseCategoryId: string | null; monthly: boolean }) => void;
}) {
  const income = transaction.transaction_type === "INCOME";
  const [tab, setTab] = useState<ToolTab>(initialTab);
  const [menuOpen, setMenuOpen] = useState(true);
  const tabs: Array<{ id: ToolTab; label: string }> = [
    { id: "split", label: income ? "Repayment" : "Split expense" },
    { id: "category", label: "Split category" },
    { id: "treatment", label: "Treatment" },
  ];

  return (
    <Dialog title="Transaction tools" onClose={onClose} wide>
      <div className="mb-4">
        <button
          type="button"
          className="mb-2 inline-flex items-center gap-1 text-xs text-muted hover:text-foreground"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          {menuOpen ? "Hide menu" : `Show menu · ${tabs.find((t) => t.id === tab)?.label}`}
        </button>
        {menuOpen ? (
          <div role="tablist" className="flex flex-col gap-1 rounded-xl bg-background p-1 text-sm sm:flex-row">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={cn("rounded-lg px-3 py-2 text-left font-medium sm:flex-1 sm:py-1.5 sm:text-center", tab === t.id ? "bg-surface shadow-sm" : "text-muted hover:text-foreground")}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <InlineDialogs>
        {tab === "split" && !income ? (
          <SplitDialog key="split" transaction={transaction} sharedExpenseId={sharedExpenseId} onClose={onClose} onSaved={() => onSaved()} />
        ) : null}
        {tab === "split" && income ? (
          <LinkIncomeDialog key="link" transaction={transaction} availableSatang={numericToSatang(transaction.amount) - linkedSatang} onClose={onClose} onSaved={() => onSaved()} />
        ) : null}
        {tab === "category" ? <SetTreatmentDialog key="category" mode="split" transaction={transaction} onClose={onClose} onSaved={onSaved} /> : null}
        {tab === "treatment" ? <SetTreatmentDialog key="treatment" transaction={transaction} onClose={onClose} onSaved={() => onSaved()} /> : null}
      </InlineDialogs>
    </Dialog>
  );
}
