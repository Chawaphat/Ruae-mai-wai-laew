export type TreatmentStatus = "PENDING" | "PARTIAL" | "COMPLETED" | "UNBALANCED" | "CANCELLED";
export type TreatmentKind = "PASS_THROUGH" | "TRANSFER";

export const STATUS_LABEL: Record<TreatmentStatus, string> = {
  PENDING: "Pending",
  PARTIAL: "Partially completed",
  COMPLETED: "Completed",
  UNBALANCED: "Unbalanced",
  CANCELLED: "Cancelled",
};

export const STATUS_HELP: Record<TreatmentStatus, string> = {
  PENDING: "Money has moved but the other side is not linked yet.",
  PARTIAL: "Some of the money in and out is linked, but not all of it.",
  COMPLETED: "Money in and out match and the expected amount is covered.",
  UNBALANCED: "There is excess money (or a mismatch) that needs your decision.",
  CANCELLED: "Ignored in every report. Allocations are kept so you can restore it.",
};

export const KIND_LABEL: Record<TreatmentKind, string> = {
  PASS_THROUGH: "Pass-through",
  TRANSFER: "Own-account transfer",
};
