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
        <h1 className="page-title">
          Reports
        </h1>
        <p className="page-description">
          View generated analytics reports, create new summaries, and export CSV files
        </p>
      </div>

      <section className="ui-card p-4 space-y-3">
        <h2 className="text-sm font-semibold text-text">Generate Report</h2>
        <form
          onSubmit={handleGenerate}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="space-y-1 text-xs">
            <span className="text-muted-text block">Period</span>
            <select
              data-testid="report-period-select"
              value={reportDraft.period}
              onChange={(e) => setReportDraft({ period: e.target.value })}
              className="ui-control px-3 py-2 text-xs"
            >
              <option value="last_7_days">Last 7 days</option>
              <option value="last_30_days">Last 30 days</option>
              <option value="last_60_days">Last 60 days</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-muted-text block">Report Type</span>
            <select
              data-testid="report-type-select"
              value={reportDraft.type}
              onChange={(e) => setReportDraft({ type: e.target.value })}
              className="ui-control px-3 py-2 text-xs"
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
            className="ui-button ui-button-primary px-4 py-2 text-xs disabled:opacity-40"
          >
            {actionLoading ? "Working..." : "Generate Report"}
          </button>
          {!canCreateReport && (
            <span className="text-[11px] text-muted-text">
              Requires permission: create_report
            </span>
          )}
        </form>

        {actionError && (
          <div
            role="alert"
            data-testid="reports-action-error"
            className="rounded-md border border-danger bg-danger-soft px-3 py-2 text-xs text-danger-text"
          >
            {actionError}
          </div>
        )}
        {actionSuccess && (
          <div
            data-testid="reports-action-success"
            className="rounded-md border border-success bg-success-soft px-3 py-2 text-xs text-success-text"
          >
            {actionSuccess}
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          data-testid="reports-error"
          className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-xs text-danger-text"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div
          data-testid="reports-loading"
          className="ui-card p-8 text-center text-sm text-muted-text"
        >
          Loading reports...
        </div>
      ) : reports.length === 0 ? (
        <div
          data-testid="reports-empty"
          className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted-text"
        >
          No reports available to display.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="ui-card lg:col-span-2 divide-y divide-border overflow-hidden">
            {reports.map((report) => {
              const isActive = activeReport?.id === report.id;
              return (
                <div
                  key={report.id}
                  data-testid={`report-row-${report.id}`}
                  onClick={() => setActiveReport(report.id)}
                  className={`p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors ${
                    isActive ? "bg-accent-soft" : "hover:bg-surface-hover"
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-text">
                      {report.name}
                    </div>
                    <div className="text-xs text-muted-text">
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
                    className="ui-button px-3 py-1.5 text-xs disabled:opacity-40"
                  >
                    Export CSV
                  </button>
                </div>
              );
            })}
          </section>

          {activeReport && (
            <aside className="ui-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-text">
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
                  className="ui-button px-2.5 py-1.5 text-xs disabled:opacity-40"
                >
                  Export CSV
                </button>
              </div>
              <pre className="rounded-lg bg-surface border border-border p-3 text-xs text-text overflow-x-auto">
                {JSON.stringify(activeReport.data, null, 2)}
              </pre>
            </aside>
          )}
        </div>
      )}
    </AppShell>
  );
}
