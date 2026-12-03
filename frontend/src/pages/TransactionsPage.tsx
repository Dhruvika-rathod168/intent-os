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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Transactions
          </h1>
          <p className="text-xs text-slate-400">
            Filter payments and click any row to inspect events, root cause, or refund
          </p>
        </div>
        <button
          type="button"
          data-testid="reset-filters"
          onClick={resetFilters}
          className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
        >
          Reset Filters
        </button>
      </div>

      <section
        aria-label="Transaction filters"
        className="rounded-xl border border-slate-800 bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Status</span>
          <select
            data-testid="filter-status"
            value={filters.status}
            onChange={(e) => setFilters({ status: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="">All statuses</option>
            <option value="success">Success</option>
            <option value="failed">Failed (filter_advanced)</option>
            <option value="pending">Pending</option>
            <option value="refunded">Refunded</option>
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Date From (filter_advanced)</span>
          <input
            type="date"
            data-testid="filter-date-from"
            value={filters.date_from}
            onChange={(e) => setFilters({ date_from: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Date To (filter_advanced)</span>
          <input
            type="date"
            data-testid="filter-date-to"
            value={filters.date_to}
            onChange={(e) => setFilters({ date_to: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Merchant</span>
          <input
            type="text"
            data-testid="filter-merchant"
            value={filters.merchant}
            placeholder="e.g. Stripe"
            onChange={(e) => setFilters({ merchant: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Min Amount (filter_advanced)</span>
          <input
            type="number"
            data-testid="filter-min-amount"
            value={filters.min_amount}
            placeholder="0"
            onChange={(e) => setFilters({ min_amount: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Max Amount (filter_advanced)</span>
          <input
            type="number"
            data-testid="filter-max-amount"
            value={filters.max_amount}
            placeholder="5000"
            onChange={(e) => setFilters({ max_amount: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Search</span>
          <input
            type="text"
            data-testid="filter-search"
            value={filters.search}
            placeholder="Customer, code, ID..."
            onChange={(e) => setFilters({ search: e.target.value })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-400 block">Limit</span>
          <select
            data-testid="filter-limit"
            value={filters.limit}
            onChange={(e) => setFilters({ limit: Number(e.target.value) })}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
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
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        {loading ? (
          <div
            data-testid="transactions-loading"
            className="p-8 text-center text-sm text-slate-400"
          >
            Loading transactions...
          </div>
        ) : transactions.length === 0 ? (
          <div
            data-testid="transactions-empty"
            className="p-8 text-center text-sm text-slate-400"
          >
            No transactions match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider border-b border-slate-800">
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
              <tbody className="divide-y divide-slate-800">
                {transactions.map((tx) => {
                  const selected = selectedTransactionId === tx.id;
                  return (
                    <tr
                      key={tx.id}
                      data-testid={`transaction-row-${tx.id}`}
                      onClick={() => void openTransaction(tx.id)}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? "bg-sky-500/10"
                          : "hover:bg-slate-800/60"
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-slate-300">
                        #{tx.id}
                      </td>
                      <td className="px-4 py-3 font-medium text-white">
                        {tx.customer}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{tx.merchant}</td>
                      <td className="px-4 py-3 text-slate-200">
                        {tx.amount.toFixed(2)} {tx.currency}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={tx.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-400">
                        {tx.failure_code ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-slate-400">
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
