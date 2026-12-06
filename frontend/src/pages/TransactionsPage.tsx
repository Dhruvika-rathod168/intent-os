import { useEffect } from "react";
import { AppShell, StatusBadge, TransactionDrawer } from "../components";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

export default function TransactionsPage() {
  const userRole = useAuthStore((s) => s.user?.role);

  const filters = useAppStore((s) => s.filters);
  const transactions = useAppStore((s) => s.transactions);
  const loading = useAppStore((s) => s.transactionsLoading);
  const error = useAppStore((s) => s.transactionsError);
  const selectedTransactionId = useAppStore((s) => s.selectedTransactionId);
  const loadTransactions = useAppStore((s) => s.loadTransactions);
  const setFilters = useAppStore((s) => s.setFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);
  const openTransaction = useAppStore((s) => s.openTransaction);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, userRole]);

  return (
    <AppShell>
      <div className="page-heading">
        <div>
          <h1 className="page-title">
            Transactions
          </h1>
          <p className="page-description">
            Filter payments and click any row to inspect events, root cause, or refund
          </p>
        </div>
        <button
          type="button"
          data-testid="reset-filters"
          onClick={resetFilters}
          className="ui-button px-3 py-2 text-xs"
        >
          Reset Filters
        </button>
      </div>

      <section
        aria-label="Transaction filters"
        className="ui-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Status</span>
          <select
            data-testid="filter-status"
            value={filters.status}
            onChange={(e) => setFilters({ status: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          >
            <option value="">All statuses</option>
            <option value="success">Success</option>
            <option value="failed">Failed (filter_advanced)</option>
            <option value="pending">Pending</option>
            <option value="refunded">Refunded</option>
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Date From (filter_advanced)</span>
          <input
            type="date"
            data-testid="filter-date-from"
            value={filters.date_from}
            onChange={(e) => setFilters({ date_from: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Date To (filter_advanced)</span>
          <input
            type="date"
            data-testid="filter-date-to"
            value={filters.date_to}
            onChange={(e) => setFilters({ date_to: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Merchant</span>
          <input
            type="text"
            data-testid="filter-merchant"
            value={filters.merchant}
            placeholder="e.g. Stripe"
            onChange={(e) => setFilters({ merchant: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Min Amount (filter_advanced)</span>
          <input
            type="number"
            data-testid="filter-min-amount"
            value={filters.min_amount}
            placeholder="0"
            onChange={(e) => setFilters({ min_amount: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Max Amount (filter_advanced)</span>
          <input
            type="number"
            data-testid="filter-max-amount"
            value={filters.max_amount}
            placeholder="5000"
            onChange={(e) => setFilters({ max_amount: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Search</span>
          <input
            type="text"
            data-testid="filter-search"
            value={filters.search}
            placeholder="Customer, code, ID..."
            onChange={(e) => setFilters({ search: e.target.value })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-muted-text block">Limit</span>
          <select
            data-testid="filter-limit"
            value={filters.limit}
            onChange={(e) => setFilters({ limit: Number(e.target.value) })}
            className="ui-control w-full px-2.5 py-2 text-xs"
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
          </select>
        </label>
      </section>

      {error && (
        <div
          role="alert"
          data-testid="transactions-error"
          className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-xs text-danger-text"
        >
          {error}
        </div>
      )}

      <section className="ui-card overflow-hidden">
        {loading ? (
          <div
            data-testid="transactions-loading"
            className="p-8 text-center text-sm text-muted-text"
          >
            Loading transactions...
          </div>
        ) : transactions.length === 0 ? (
          <div
            data-testid="transactions-empty"
            className="p-8 text-center text-sm text-muted-text"
          >
            No transactions match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table text-xs">
              <thead className="border-b border-border">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Merchant</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Failure Code</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => {
                  const selected = selectedTransactionId === tx.id;
                  return (
                    <tr
                      key={tx.id}
                      data-testid={`transaction-row-${tx.id}`}
                      onClick={() => void openTransaction(tx.id)}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? "bg-accent-soft"
                          : "hover:bg-surface-hover"
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-muted-text">
                        #{tx.id}
                      </td>
                      <td className="px-4 py-3 font-medium text-text">
                        {tx.customer}
                      </td>
                      <td className="px-4 py-3 text-muted-text">{tx.merchant}</td>
                      <td className="px-4 py-3 text-text">
                        {tx.amount.toFixed(2)} {tx.currency}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={tx.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-text">
                        {tx.failure_code ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-muted-text">
                        {new Date(tx.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <TransactionDrawer />
    </AppShell>
  );
}
