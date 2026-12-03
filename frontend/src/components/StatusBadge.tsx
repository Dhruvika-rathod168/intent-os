import { type TransactionStatus } from "../api/client";

const STATUS_STYLES: Record<TransactionStatus, string> = {
  success: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  pending: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  refunded: "bg-slate-500/20 text-slate-300 border-slate-500/40",
};

interface StatusBadgeProps {
  status: TransactionStatus;
}

export default function StatusBadge({ status }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium capitalize border ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
