import { useEffect } from "react";
import { AppShell, StatusBadge } from "../components";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

export default function DashboardPage() {
  const userRole = useAuthStore((s) => s.user?.role);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const items = useAppStore((s) => s.dashboardTransactions);
  const loading = useAppStore((s) => s.dashboardLoading);
  const error = useAppStore((s) => s.dashboardError);
  const loadDashboard = useAppStore((s) => s.loadDashboard);
  const navigate = useAppStore((s) => s.navigate);
  const setFilters = useAppStore((s) => s.setFilters);
  const openTransaction = useAppStore((s) => s.openTransaction);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, userRole]);

  const totalCount = items.length;
  const failedItems = items.filter((tx) => tx.status === "failed");
  const failedCount = failedItems.length;
  const successCount = items.filter((tx) => tx.status === "success").length;
  const successRate =
    totalCount > 0 ? ((successCount / totalCount) * 100).toFixed(1) : "0.0";

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const todayFailures = failedItems.filter((tx) =>
    tx.created_at.slice(0, 10) === todayPrefix
  ).length;
  const recentFailed = failedItems.slice(0, 8);
  const canFilterFailed = hasPermission("filter_advanced");

  const handleViewAllFailed = () => {
    setFilters({ status: "failed" });
    navigate("/transactions");
  };

  const handleInspectFailed = (id: number) => {
    navigate("/transactions");
    void openTransaction(id);
  };

  return (
    <AppShell>
      <div className="page-heading">
        <div>
          <h1 className="page-title">
            Payments Dashboard
          </h1>
          <p className="page-description">
            Overview of recent transaction health and failed payments
          </p>
        </div>
        <button
          type="button"
          data-testid="dashboard-view-all-failed"
          disabled={!canFilterFailed}
          title={
            canFilterFailed
              ? "Filter transactions to failed payments"
              : "Requires permission: filter_advanced"
          }
          onClick={handleViewAllFailed}
          className="ui-button px-3 py-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
        >
          View All Failed
        </button>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="dashboard-error"
          className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-xs text-danger-text"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div
          data-testid="dashboard-loading"
          className="ui-card p-8 text-center text-sm text-muted-text"
        >
          Loading dashboard summary...
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div
              data-testid="dashboard-card-total"
              className="ui-card metric-card space-y-1"
            >
              <div className="text-xs text-muted-text">Total Transactions</div>
              <div className="text-2xl font-semibold text-text">
                {totalCount}
              </div>
            </div>
            <div
              data-testid="dashboard-card-failed"
              className="ui-card metric-card metric-card-danger space-y-1"
            >
              <div className="text-xs text-muted-text">Failed Transactions</div>
              <div className="text-2xl font-semibold text-danger-text">
                {failedCount}
              </div>
            </div>
            <div
              data-testid="dashboard-card-success-rate"
              className="ui-card metric-card metric-card-success space-y-1"
            >
              <div className="text-xs text-muted-text">Success Rate</div>
              <div className="text-2xl font-semibold text-success-text">
                {successRate}%
              </div>
            </div>
            <div
              data-testid="dashboard-card-today-failures"
              className="ui-card metric-card metric-card-warning space-y-1"
            >
              <div className="text-xs text-muted-text">Today&apos;s Failures</div>
              <div className="text-2xl font-semibold text-warning-text">
                {todayFailures}
              </div>
            </div>
          </section>

          <section className="ui-card overflow-hidden">
            <div className="surface-panel-header px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text">
                Recent Failed Transactions
              </h2>
              <span className="text-xs text-muted-text">
                Showing {recentFailed.length} of {failedCount}
              </span>
            </div>

            {recentFailed.length === 0 ? (
              <div
                data-testid="dashboard-empty"
                className="p-8 text-center text-sm text-muted-text"
              >
                No failed transactions found.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {recentFailed.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    data-testid={`dashboard-failed-row-${tx.id}`}
                    onClick={() => handleInspectFailed(tx.id)}
                    className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-text">
                        #{tx.id} · {tx.customer}
                      </div>
                      <div className="text-xs text-muted-text">
                        {tx.merchant} ·{" "}
                        <span className="font-mono text-danger-text">
                          {tx.failure_code ?? "FAILED"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium text-text">
                        {tx.amount.toFixed(2)} {tx.currency}
                      </span>
                      <StatusBadge status={tx.status} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </AppShell>
  );
}
