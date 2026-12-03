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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Payments Dashboard
          </h1>
          <p className="text-xs text-slate-400">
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
          className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          View All Failed
        </button>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="dashboard-error"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div
          data-testid="dashboard-loading"
          className="rounded-xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400"
        >
          Loading dashboard summary...
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div
              data-testid="dashboard-card-total"
              className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-1"
            >
              <div className="text-xs text-slate-400">Total Transactions</div>
              <div className="text-2xl font-semibold text-white">
                {totalCount}
              </div>
            </div>
            <div
              data-testid="dashboard-card-failed"
              className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-1"
            >
              <div className="text-xs text-slate-400">Failed Transactions</div>
              <div className="text-2xl font-semibold text-rose-400">
                {failedCount}
              </div>
            </div>
            <div
              data-testid="dashboard-card-success-rate"
              className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-1"
            >
              <div className="text-xs text-slate-400">Success Rate</div>
              <div className="text-2xl font-semibold text-emerald-400">
                {successRate}%
              </div>
            </div>
            <div
              data-testid="dashboard-card-today-failures"
              className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-1"
            >
              <div className="text-xs text-slate-400">Today&apos;s Failures</div>
              <div className="text-2xl font-semibold text-amber-300">
                {todayFailures}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Recent Failed Transactions
              </h2>
              <span className="text-xs text-slate-400">
                Showing {recentFailed.length} of {failedCount}
              </span>
            </div>

            {recentFailed.length === 0 ? (
              <div
                data-testid="dashboard-empty"
                className="p-8 text-center text-sm text-slate-400"
              >
                No failed transactions found.
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {recentFailed.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    data-testid={`dashboard-failed-row-${tx.id}`}
                    onClick={() => handleInspectFailed(tx.id)}
                    className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-800/60 transition-colors cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-white">
                        #{tx.id} · {tx.customer}
                      </div>
                      <div className="text-xs text-slate-400">
                        {tx.merchant} ·{" "}
                        <span className="font-mono text-rose-300">
                          {tx.failure_code ?? "FAILED"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium text-slate-200">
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
