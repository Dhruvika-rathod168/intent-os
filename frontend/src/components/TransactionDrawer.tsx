import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import StatusBadge from "./StatusBadge";

export default function TransactionDrawer() {
  const drawerOpen = useAppStore((s) => s.drawerOpen);
  const selectedTransaction = useAppStore((s) => s.selectedTransaction);
  const transactionEvents = useAppStore((s) => s.transactionEvents);
  const transactionRootCause = useAppStore((s) => s.transactionRootCause);
  const drawerLoading = useAppStore((s) => s.drawerLoading);
  const drawerError = useAppStore((s) => s.drawerError);
  const drawerEventsError = useAppStore((s) => s.drawerEventsError);
  const refundLoading = useAppStore((s) => s.refundLoading);
  const refundError = useAppStore((s) => s.refundError);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const refundTransaction = useAppStore((s) => s.refundTransaction);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  if (!drawerOpen) return null;

  const canRefund = hasPermission("refund_transaction");
  const isRefundableStatus = selectedTransaction?.status === "success";
  const refundDisabled =
    !canRefund || !isRefundableStatus || refundLoading || drawerLoading;
  const refundTooltip = !canRefund
    ? "Requires permission: refund_transaction"
    : !isRefundableStatus
      ? "Only transactions with status 'success' can be refunded"
      : "Issue full refund";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <aside
        data-testid="transaction-drawer"
        aria-label="Transaction details"
        className="w-full max-w-xl h-full overflow-y-auto bg-slate-900 border-l border-slate-800 p-6 space-y-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Transaction {selectedTransaction ? `#${selectedTransaction.id}` : ""}
            </h2>
            <p className="text-xs text-slate-400">
              Payment record, lifecycle events, and failure analysis
            </p>
          </div>
          <button
            type="button"
            data-testid="close-drawer"
            onClick={closeDrawer}
            className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
        </div>

        {drawerLoading && (
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
            Loading transaction details...
          </div>
        )}

        {drawerError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200"
          >
            {drawerError}
          </div>
        )}

        {selectedTransaction && (
          <>
            <section className="rounded-lg border border-slate-800 bg-slate-950 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">
                  {selectedTransaction.customer}
                </span>
                <StatusBadge status={selectedTransaction.status} />
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-slate-400">Merchant</dt>
                  <dd className="text-slate-100 font-medium">
                    {selectedTransaction.merchant}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Amount</dt>
                  <dd className="text-slate-100 font-medium">
                    {selectedTransaction.amount.toFixed(2)}{" "}
                    {selectedTransaction.currency}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Failure Code</dt>
                  <dd className="font-mono text-slate-200">
                    {selectedTransaction.failure_code ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Created At</dt>
                  <dd className="text-slate-200">
                    {new Date(selectedTransaction.created_at).toLocaleString()}
                  </dd>
                </div>
              </dl>

              <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-800">
                <button
                  type="button"
                  data-testid="refund-transaction-button"
                  disabled={refundDisabled}
                  title={refundTooltip}
                  onClick={() => void refundTransaction(selectedTransaction.id)}
                  className="rounded-md bg-rose-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {refundLoading ? "Refunding..." : "Refund Transaction"}
                </button>
                {!canRefund && (
                  <span className="text-[11px] text-slate-400">
                    Requires permission: refund_transaction
                  </span>
                )}
              </div>

              {refundError && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                >
                  {refundError}
                </div>
              )}
            </section>

            {drawerEventsError && (
              <div
                role="alert"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200"
              >
                {drawerEventsError}
              </div>
            )}

            {transactionRootCause && (
              <section
                data-testid="drawer-root-cause"
                className="rounded-lg border border-slate-800 bg-slate-950 p-4 space-y-2.5"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                  Root Cause Analysis
                </h3>
                <p className="text-sm text-white font-medium">
                  {transactionRootCause.cause}
                </p>
                <div className="space-y-1">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    Evidence
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                    {transactionRootCause.evidence.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md bg-slate-900 border border-slate-800 p-2.5 text-xs text-slate-200">
                  <span className="font-semibold text-emerald-300">
                    Suggested resolution:{" "}
                  </span>
                  {transactionRootCause.suggested_resolution}
                </div>
              </section>
            )}

            {!drawerEventsError && (
              <section
                data-testid="drawer-events-list"
                className="rounded-lg border border-slate-800 bg-slate-950 p-4 space-y-3"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Lifecycle Events ({transactionEvents.length})
                </h3>
                {transactionEvents.length === 0 ? (
                  <p className="text-xs text-slate-400">No events recorded.</p>
                ) : (
                  <ol className="space-y-2.5">
                    {transactionEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="rounded-md border border-slate-800 bg-slate-900 px-3 py-2 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sky-300">{ev.type}</span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(ev.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-slate-200">{ev.message}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
