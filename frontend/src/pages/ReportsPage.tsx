import { useEffect, type FormEvent } from "react";
import { AppShell } from "../components";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

export default function ReportsPage() {
  const userRole = useAuthStore((s) => s.user?.role);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const reports = useAppStore((s) => s.reports);
  const loading = useAppStore((s) => s.reportsLoading);
  const error = useAppStore((s) => s.reportsError);
  const activeReportId = useAppStore((s) => s.activeReportId);
  const reportDraft = useAppStore((s) => s.reportDraft);
  const actionLoading = useAppStore((s) => s.reportActionLoading);
  const actionError = useAppStore((s) => s.reportActionError);
  const actionSuccess = useAppStore((s) => s.reportActionSuccess);

  const loadReports = useAppStore((s) => s.loadReports);
  const setActiveReport = useAppStore((s) => s.setActiveReport);
  const setReportDraft = useAppStore((s) => s.setReportDraft);
  const generateReport = useAppStore((s) => s.generateReport);
  const exportReport = useAppStore((s) => s.exportReport);

  useEffect(() => {
    void loadReports();
  }, [loadReports, userRole]);

  const canCreateReport = hasPermission("create_report");
  const canExportReport = hasPermission("export_report");
  const activeReport =
    reports.find((r) => r.id === activeReportId) ?? reports[0] ?? null;

  const handleGenerate = async (event: FormEvent) => {
    event.preventDefault();
    await generateReport();
  };

  return (
    <AppShell>
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white">
          Reports
        </h1>
        <p className="text-xs text-slate-400">
          View generated analytics reports, create new summaries, and export CSV files
        </p>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-white">Generate Report</h2>
        <form
          onSubmit={handleGenerate}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Period</span>
            <select
              data-testid="report-period-select"
              value={reportDraft.period}
              onChange={(e) => setReportDraft({ period: e.target.value })}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
            >
              <option value="last_7_days">Last 7 days</option>
              <option value="last_30_days">Last 30 days</option>
              <option value="last_60_days">Last 60 days</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Report Type</span>
            <select
              data-testid="report-type-select"
              value={reportDraft.type}
              onChange={(e) => setReportDraft({ type: e.target.value })}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
            >
              <option value="summary">Summary</option>
              <option value="failures">Failures</option>
              <option value="merchants">Merchants</option>
            </select>
          </label>

          <button
            type="submit"
            data-testid="generate-report-button"
            disabled={!canCreateReport || actionLoading}
            title={
              canCreateReport
                ? "Generate a new analytics report"
                : "Requires permission: create_report"
            }
            className="rounded-md bg-sky-500 px-4 py-1.5 text-xs font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {actionLoading ? "Working..." : "Generate Report"}
          </button>
          {!canCreateReport && (
            <span className="text-[11px] text-slate-400">
              Requires permission: create_report
            </span>
          )}
        </form>

        {actionError && (
          <div
            role="alert"
            data-testid="reports-action-error"
            className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            {actionError}
          </div>
        )}
        {actionSuccess && (
          <div
            data-testid="reports-action-success"
            className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            {actionSuccess}
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          data-testid="reports-error"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div
          data-testid="reports-loading"
          className="rounded-xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400"
        >
          Loading reports...
        </div>
      ) : reports.length === 0 ? (
        <div
          data-testid="reports-empty"
          className="rounded-xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400"
        >
          No reports available to display.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900 divide-y divide-slate-800 overflow-hidden">
            {reports.map((report) => {
              const isActive = activeReport?.id === report.id;
              return (
                <div
                  key={report.id}
                  data-testid={`report-row-${report.id}`}
                  onClick={() => setActiveReport(report.id)}
                  className={`p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors ${
                    isActive ? "bg-sky-500/10" : "hover:bg-slate-800/60"
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-white">
                      {report.name}
                    </div>
                    <div className="text-xs text-slate-400">
                      Period: {report.period} · Created{" "}
                      {new Date(report.created_at).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`export-report-button-${report.id}`}
                    disabled={!canExportReport || actionLoading}
                    title={
                      canExportReport
                        ? "Download report CSV"
                        : "Requires permission: export_report"
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      void exportReport(report.id);
                    }}
                    className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Export CSV
                  </button>
                </div>
              );
            })}
          </section>

          {activeReport && (
            <aside className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">
                  Report #{activeReport.id} Data
                </h2>
                <button
                  type="button"
                  data-testid="active-report-export-button"
                  disabled={!canExportReport || actionLoading}
                  title={
                    canExportReport
                      ? "Download report CSV"
                      : "Requires permission: export_report"
                  }
                  onClick={() => void exportReport(activeReport.id)}
                  className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  Export CSV
                </button>
              </div>
              <pre className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 overflow-x-auto">
                {JSON.stringify(activeReport.data, null, 2)}
              </pre>
            </aside>
          )}
        </div>
      )}
    </AppShell>
  );
}
