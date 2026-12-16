import { cn } from "@/lib/utils/cn";
import type { SharedStatus } from "@/lib/db/shared";

const styles: Record<SharedStatus, string> = {
  PENDING: "bg-warning-soft text-foreground",
  PARTIAL: "bg-background text-foreground border border-border",
  SETTLED: "bg-primary-soft text-primary",
};
const labels: Record<SharedStatus, string> = { PENDING: "Pending", PARTIAL: "Partially settled", SETTLED: "Settled" };

export function StatusBadge({ status }: { status: SharedStatus }) {
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", styles[status])}>{labels[status]}</span>;
}
