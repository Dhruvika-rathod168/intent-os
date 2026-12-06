import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import {
  exportAuditRowsRequest,
  fetchAuditRowsRequest,
  type AuditFilters,
  type AuditLogRow,
  type AuditStatus,
} from "../api/client";
import { AppShell } from "../components";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

type ViewMode = "table" | "workflows";
type ExportFormat = "csv" | "json";

interface FilterForm {
  status: AuditStatus | "";
  action: string;
  dateFrom: string;
  dateTo: string;
  workflowId: string;
}

const EMPTY_FILTERS: FilterForm = {
  status: "",
  action: "",
  dateFrom: "",
  dateTo: "",
  workflowId: "",
};

const STATUS_TONES: Record<AuditStatus, string> = {
  success: "success",
  failed: "danger",
  skipped: "skipped",
  denied: "denied",
  cancelled: "cancelled",
};

function StatusBadge({
  status,
  testId,
}: {
  status: AuditStatus;
  testId: string;
}) {
  return (
    <span
      data-testid={testId}
      className={`ui-badge ui-badge-${STATUS_TONES[status]} px-2 py-0.5 text-[11px] capitalize`}
    >
      {status}
    </span>
  );
}

function auditFilters(form: FilterForm): AuditFilters {
  return {
    status: form.status || undefined,
    action: form.action.trim() || undefined,
    date_from: form.dateFrom || undefined,
    date_to: form.dateTo || undefined,
    workflow_id: form.workflowId.trim() || undefined,
    limit: 200,
  };
}

function formatValue(value: unknown): string {
  return value == null ? "Not recorded" : JSON.stringify(value, null, 2);
}

function AuditDetails({ row }: { row: AuditLogRow }) {
  return (
    <details
      data-testid={`audit-details-${row.id}`}
      className="mt-2 rounded-md border border-border bg-surface px-3 py-2"
    >
      <summary
        data-testid={`audit-details-toggle-${row.id}`}
        className="cursor-pointer text-xs text-accent-text"
      >
        Step details
      </summary>
      <dl className="mt-3 grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
        <div data-testid={`audit-params-${row.id}`}>
          <dt className="mb-1 text-muted-text">Parameters</dt>
          <dd className="whitespace-pre-wrap break-all text-text">
            {formatValue(row.params)}
          </dd>
        </div>
        <div data-testid={`audit-permission-${row.id}`}>
          <dt className="mb-1 text-muted-text">Permission result</dt>
          <dd className="whitespace-pre-wrap break-all text-text">
            {formatValue(row.permission_result)}
          </dd>
        </div>
        <div data-testid={`audit-verification-${row.id}`}>
          <dt className="mb-1 text-muted-text">Verification result</dt>
          <dd className="text-text">{row.verification_result}</dd>
        </div>
        <div data-testid={`audit-recovery-${row.id}`}>
          <dt className="mb-1 text-muted-text">Recovery decision</dt>
          <dd className="text-text">{row.recovery_decision ?? "None"}</dd>
        </div>
        <div data-testid={`audit-error-${row.id}`} className="md:col-span-2">
          <dt className="mb-1 text-muted-text">Error</dt>
          <dd className="whitespace-pre-wrap break-all text-text">
            {formatValue(row.error)}
          </dd>
        </div>
      </dl>
    </details>
  );
}

function AuditRow({ row }: { row: AuditLogRow }) {
  return (
    <tr data-testid={`audit-row-${row.id}`} className="border-t border-border">
      <td className="px-3 py-3 align-top">
        <StatusBadge status={row.status} testId={`audit-status-${row.id}`} />
      </td>
      <td className="px-3 py-3 align-top text-text">
        {row.row_type === "workflow_summary" ? "Workflow summary" : row.action}
        <AuditDetails row={row} />
      </td>
      <td className="whitespace-nowrap px-3 py-3 align-top text-muted-text">
        {new Date(row.timestamp).toLocaleString()}
      </td>
      <td className="px-3 py-3 align-top font-mono text-[11px] text-muted-text">
        {row.workflow_id}
      </td>
    </tr>
  );
}

export default function AuditHistoryPage() {
  const location = useLocation();
  const token = useAuthStore((state) => state.token);
  const hasPermission = useAuthStore((state) => state.hasPermission);
  const demoResetVersion = useAppStore((state) => state.demoResetVersion);
  const [form, setForm] = useState<FilterForm>(() => ({
    ...EMPTY_FILTERS,
    workflowId: new URLSearchParams(location.search).get("workflow_id") ?? "",
  }));
  const [appliedFilters, setAppliedFilters] = useState<AuditFilters>(() =>
    auditFilters({
      ...EMPTY_FILTERS,
      workflowId: new URLSearchParams(location.search).get("workflow_id") ?? "",
    })
  );
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("csv");

  const canExport = hasPermission("export_report");

  useEffect(() => {
    const workflowId =
      new URLSearchParams(location.search).get("workflow_id") ?? "";
    const nextForm = { ...EMPTY_FILTERS, workflowId };
    setForm(nextForm);
    setAppliedFilters(auditFilters(nextForm));
  }, [location.search]);

  const loadRows = useCallback(async () => {
    if (!token) {
      setError("Sign in to view action history.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setRows(await fetchAuditRowsRequest(token, appliedFilters));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to load action history."
      );
    } finally {
      setLoading(false);
    }
  }, [appliedFilters, demoResetVersion, token]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const workflowGroups = useMemo(() => {
    const groups = new Map<string, AuditLogRow[]>();
    for (const row of rows) {
      const group = groups.get(row.workflow_id) ?? [];
      group.push(row);
      groups.set(row.workflow_id, group);
    }
    return [...groups.entries()].map(([workflowId, groupRows]) => ({
      workflowId,
      rows: [...groupRows].sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
      summary: groupRows.find((row) => row.row_type === "workflow_summary"),
    }));
  }, [rows]);

  const applyFilters = (event: FormEvent) => {
    event.preventDefault();
    setAppliedFilters(auditFilters(form));
  };

  const clearFilters = () => {
    setForm(EMPTY_FILTERS);
    setAppliedFilters({ limit: 200 });
  };

  const exportRows = async () => {
    if (!canExport || !token) return;
    setExporting(true);
    setError(null);
    try {
      const { blob, filename } = await exportAuditRowsRequest(
        token,
        exportFormat,
        appliedFilters
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to export action history."
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppShell>
      <section data-testid="audit-history-page" className="space-y-5">
        <header>
          <h1 data-testid="audit-history-title" className="page-title">
            Action History
          </h1>
          <p className="page-description">
            Read-only record of workflow actions, permissions, verification, and recovery.
          </p>
        </header>

        <form
          data-testid="audit-filter-form"
          onSubmit={applyFilters}
          className="ui-card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <label className="space-y-1 text-xs text-muted-text">
            <span className="block">Status</span>
            <select
              data-testid="audit-filter-status"
              value={form.status}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  status: event.target.value as AuditStatus | "",
                }))
              }
              className="ui-control w-full px-3 py-2"
            >
              <option value="">All statuses</option>
              {(["success", "failed", "skipped", "denied", "cancelled"] as const).map(
                (status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                )
              )}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-text">
            <span className="block">Action</span>
            <input
              data-testid="audit-filter-action"
              value={form.action}
              onChange={(event) =>
                setForm((current) => ({ ...current, action: event.target.value }))
              }
              placeholder="Filter by action"
              className="ui-control w-full px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-text">
            <span className="block">From</span>
            <input
              data-testid="audit-filter-date-from"
              type="date"
              value={form.dateFrom}
              onChange={(event) =>
                setForm((current) => ({ ...current, dateFrom: event.target.value }))
              }
              className="ui-control w-full px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-text">
            <span className="block">To</span>
            <input
              data-testid="audit-filter-date-to"
              type="date"
              value={form.dateTo}
              onChange={(event) =>
                setForm((current) => ({ ...current, dateTo: event.target.value }))
              }
              className="ui-control w-full px-3 py-2"
            />
          </label>
          <label className="space-y-1 text-xs text-muted-text">
            <span className="block">Workflow</span>
            <input
              data-testid="audit-filter-workflow"
              value={form.workflowId}
              onChange={(event) =>
                setForm((current) => ({ ...current, workflowId: event.target.value }))
              }
              placeholder="Workflow ID"
              className="ui-control w-full px-3 py-2"
            />
          </label>
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
            <button
              type="submit"
              data-testid="audit-apply-filters"
              className="ui-button ui-button-primary px-4 py-2 text-xs"
            >
              Apply filters
            </button>
            <button
              type="button"
              data-testid="audit-clear-filters"
              onClick={clearFilters}
              className="ui-button px-4 py-2 text-xs"
            >
              Clear
            </button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div
                data-testid="audit-view-switcher"
                role="group"
                aria-label="History view"
                className="flex rounded-md border border-border p-0.5"
              >
                <button
                  type="button"
                  data-testid="audit-view-table"
                  aria-pressed={viewMode === "table"}
                  onClick={() => setViewMode("table")}
                  className={`rounded px-2.5 py-1 text-xs ${
                    viewMode === "table" ? "bg-surface-hover text-text" : "text-muted-text"
                  }`}
                >
                  Table
                </button>
                <button
                  type="button"
                  data-testid="audit-view-workflows"
                  aria-pressed={viewMode === "workflows"}
                  onClick={() => setViewMode("workflows")}
                  className={`rounded px-2.5 py-1 text-xs ${
                    viewMode === "workflows" ? "bg-surface-hover text-text" : "text-muted-text"
                  }`}
                >
                  Workflows
                </button>
              </div>
              <select
                data-testid="audit-export-format"
                value={exportFormat}
                onChange={(event) => setExportFormat(event.target.value as ExportFormat)}
                aria-label="Export format"
                className="ui-control px-2.5 py-2 text-xs"
              >
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
              <button
                type="button"
                data-testid="audit-export-button"
                disabled={!canExport || exporting}
                title={
                  canExport
                    ? `Export action history as ${exportFormat.toUpperCase()}`
                    : "Requires permission: export_report"
                }
                onClick={() => void exportRows()}
                className="ui-button px-3 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                {exporting ? "Exporting..." : "Export"}
              </button>
            </div>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            data-testid="audit-error"
            className="rounded-lg border border-danger bg-danger-soft px-4 py-3 text-xs text-danger-text"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div
            data-testid="audit-loading"
            className="ui-card p-8 text-center text-sm text-muted-text"
          >
            Loading action history...
          </div>
        ) : rows.length === 0 ? (
          <div
            data-testid="audit-empty"
            className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted-text"
          >
            No action history matches these filters.
          </div>
        ) : viewMode === "table" ? (
          <div className="ui-card overflow-x-auto">
            <table data-testid="audit-table" className="ui-table min-w-[760px] text-xs">
              <thead className="bg-surface text-muted-text">
                <tr>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Action</th>
                  <th className="px-3 py-3 font-medium">Date</th>
                  <th className="px-3 py-3 font-medium">Workflow</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <AuditRow key={row.id} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div data-testid="audit-workflow-groups" className="space-y-3">
            {workflowGroups.map((group) => (
              <section
                key={group.workflowId}
                data-testid={`audit-workflow-${group.workflowId}`}
                className="ui-card p-4"
              >
                <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="font-mono text-xs text-accent-text">
                      Workflow {group.workflowId}
                    </h2>
                    <p className="mt-1 text-xs text-muted-text">
                      {group.summary?.utterance ?? group.rows[0]?.utterance}
                    </p>
                  </div>
                  {group.summary && (
                    <StatusBadge
                      status={group.summary.status}
                      testId={`audit-workflow-summary-status-${group.summary.id}`}
                    />
                  )}
                </header>
                <div className="space-y-2">
                  {group.rows.map((row) => (
                    <article
                      key={row.id}
                      data-testid={`audit-workflow-row-${row.id}`}
                      className="rounded-lg border border-border bg-surface p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-text">
                          {row.row_type === "workflow_summary"
                            ? `Workflow summary · ${row.workflow_outcome}`
                            : row.action}
                        </span>
                        <StatusBadge
                          status={row.status}
                          testId={`audit-workflow-status-${row.id}`}
                        />
                      </div>
                      <AuditDetails row={row} />
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
