import type { PaymentStatus } from "@/lib/recurring/plans";

export const STATUS_LABEL: Record<PaymentStatus, string> = { paid: "Paid", partial: "Partly paid", overdue: "Not paid", due: "Due", upcoming: "Upcoming" };
export const STATUS_CLASS: Record<PaymentStatus, string> = {
  paid: "bg-primary-soft text-primary",
  partial: "bg-background text-foreground",
  overdue: "bg-danger/10 text-danger",
  due: "bg-background text-foreground",
  upcoming: "bg-background text-muted",
};

export function StatusBadge({ status }: { status: PaymentStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>;
}
