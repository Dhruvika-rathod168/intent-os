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
    <div className="drawer-overlay fixed inset-0 z-50 flex justify-end">
      <aside
        data-testid="transaction-drawer"
        aria-label="Transaction details"
        className="transaction-drawer w-full max-w-xl h-full overflow-y-auto p-6 space-y-6"
      >
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div>
            <h2 className="text-lg font-semibold text-text">
              Transaction {selectedTransaction ? `#${selectedTransaction.id}` : ""}
            </h2>
            <p className="text-xs text-muted-text">
              Payment record, lifecycle events, and failure analysis
            </p>
          </div>
          <button
            type="button"
            data-testid="close-drawer"
            onClick={closeDrawer}
            className="ui-button px-3 py-1.5 text-xs"
          >
            Close
          </button>
        </div>

        {drawerLoading && (
          <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted-text">
            Loading transaction details...
          </div>
        )}

        {drawerError && (
          <div
            role="alert"
            className="rounded-lg border border-danger bg-danger-soft p-4 text-xs text-danger-text"
          >
            {drawerError}
          </div>
        )}

        {selectedTransaction && (
          <>
            <section className="rounded-lg border border-border bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-text">
                  {selectedTransaction.customer}
                </span>
                <StatusBadge status={selectedTransaction.status} />
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-muted-text">Merchant</dt>
                  <dd className="text-text font-medium">
                    {selectedTransaction.merchant}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-text">Amount</dt>
                  <dd className="text-text font-medium">
                    {selectedTransaction.amount.toFixed(2)}{" "}
                    {selectedTransaction.currency}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-text">Failure Code</dt>
                  <dd className="font-mono text-text">
                    {selectedTransaction.failure_code ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-text">Created At</dt>
                  <dd className="text-text">
                    {new Date(selectedTransaction.created_at).toLocaleString()}
                  </dd>
                </div>
              </dl>

              <div className="pt-2 flex items-center justify-between gap-3 border-t border-border">
                <button
                  type="button"
                  data-testid="refund-transaction-button"
                  disabled={refundDisabled}
                  title={refundTooltip}
                  onClick={() => void refundTransaction(selectedTransaction.id)}
                  className="ui-button ui-button-danger px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {refundLoading ? "Refunding..." : "Refund Transaction"}
                </button>
                {!canRefund && (
                  <span className="text-[11px] text-muted-text">
                    Requires permission: refund_transaction
                  </span>
                )}
              </div>

              {refundError && (
                <div
                  role="alert"
                  className="rounded-md border border-danger bg-danger-soft px-3 py-2 text-xs text-danger-text"
                >
                  {refundError}
                </div>
              )}
            </section>

            {drawerEventsError && (
              <div
                role="alert"
                className="rounded-lg border border-warning bg-warning-soft p-4 text-xs text-warning-text"
              >
                {drawerEventsError}
              </div>
            )}

            {transactionRootCause && (
              <section
                data-testid="drawer-root-cause"
                className="rounded-lg border border-border bg-surface p-4 space-y-2.5"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-accent-text">
                  Root Cause Analysis
                </h3>
                <p className="text-sm text-text font-medium">
                  {transactionRootCause.cause}
                </p>
                <div className="space-y-1">
                  <div className="text-[11px] uppercase tracking-wider text-muted-text">
                    Evidence
                  </div>
                  <ul className="space-y-1 text-xs text-muted-text list-disc pl-4">
                    {transactionRootCause.evidence.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md bg-surface border border-border p-2.5 text-xs text-text">
                  <span className="font-semibold text-success-text">
                    Suggested resolution:{" "}
                  </span>
                  {transactionRootCause.suggested_resolution}
                </div>
              </section>
            )}

            {!drawerEventsError && (
              <section
                data-testid="drawer-events-list"
                className="rounded-lg border border-border bg-surface p-4 space-y-3"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-text">
                  Lifecycle Events ({transactionEvents.length})
                </h3>
                {transactionEvents.length === 0 ? (
                  <p className="text-xs text-muted-text">No events recorded.</p>
                ) : (
                  <ol className="space-y-2.5">
                    {transactionEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="rounded-md border border-border bg-surface px-3 py-2 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-accent-text">{ev.type}</span>
                          <span className="text-[11px] text-muted-text">
                            {new Date(ev.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-text">{ev.message}</p>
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
