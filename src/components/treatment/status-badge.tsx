import { cn } from "@/lib/utils/cn";
import { STATUS_HELP, STATUS_LABEL, type TreatmentStatus } from "@/lib/treatment/status";

const styles: Record<TreatmentStatus, string> = {
  PENDING: "bg-warning-soft text-foreground",
  PARTIAL: "bg-background text-foreground border border-border",
  COMPLETED: "bg-primary-soft text-primary",
  UNBALANCED: "bg-danger/10 text-danger",
  CANCELLED: "bg-background text-muted line-through",
};

export function TreatmentStatusBadge({ status }: { status: TreatmentStatus }) {
  return (
    <span title={STATUS_HELP[status]} className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", styles[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}
