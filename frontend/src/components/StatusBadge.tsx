import { type TransactionStatus } from "../api/client";

const STATUS_TONE: Record<TransactionStatus, string> = {
  success: "success",
  failed: "danger",
  pending: "warning",
  refunded: "neutral",
};

interface StatusBadgeProps {
  status: TransactionStatus;
}

export default function StatusBadge({ status }: StatusBadgeProps) {
  return (
    <span
      className={`ui-badge ui-badge-${STATUS_TONE[status]} px-2 py-0.5 text-[11px] capitalize`}
    >
      {status}
    </span>
  );
}
