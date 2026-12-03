import { create } from "zustand";
import {
  ApiClientError,
  type GenerateReportParams,
  type ProductCompareResult,
  type ProductItem,
  type ReportItem,
  type RootCauseResult,
  type TransactionEventItem,
  type TransactionFilters,
  type TransactionItem,
  type UserRole,
  compareProductsRequest,
  exportReportCsvRequest,
  fetchProductsRequest,
  fetchReportsRequest,
  fetchTransactionEventsRequest,
  fetchTransactionRequest,
  fetchTransactionRootCauseRequest,
  fetchTransactionsRequest,
  generateReportRequest,
  refundTransactionRequest,
  resetDemoRequest,
} from "../api/client";
import { useAuthStore } from "./useAuthStore";
import type { WorkflowStep } from "../intent/executor";

export const DEFAULT_TRANSACTION_FILTERS: TransactionFilters = {
  status: "",
  date_from: "",
  date_to: "",
  min_amount: "",
  max_amount: "",
  merchant: "",
  search: "",
  limit: 50,
};

export type IntentPhase =
  | "idle"
  | "understanding"
  | "planned"
  | "running"
  | "clarifying"
  | "finished"
  | "error";

export type IntentStepStatus =
  | "pending"
  | "running"
  | "verifying"
  | "success"
  | "failed"
  | "skipped"
  | "denied"
  | "already_satisfied";

export interface IntentOutcome {
  status: "success" | "partial" | "failed" | "cancelled" | "empty-result";
  summary: string;
  completed: string[];
  skipped: string[];
  denied: string[];
}

export interface IntentRecoveryMessage {
  stepId: string;
  decision: string;
  reason: string;
}

let routerNavigateFn: ((path: string) => void) | null = null;

function getTokenOrRedirect(navigate: (path: string) => void): string | null {
  const token = useAuthStore.getState().token;
  if (!token) {
    navigate("/login");
    return null;
  }
  return token;
}

function handleApiFailure(
  err: unknown,
  navigate: (path: string) => void
): string {
  if (err instanceof ApiClientError) {
    if (err.status === 401) {
      useAuthStore.getState().logout();
      navigate("/login");
      return "Session expired or unauthorized. Please sign in again.";
    }
    if (err.status === 403) {
      const allowed = err.allowedRoles?.length
        ? ` Allowed roles: ${err.allowedRoles.join(", ")}.`
        : "";
      const perm = err.requiredPermission
        ? ` (requires '${err.requiredPermission}')`
        : "";
      return `Permission denied${perm}: ${err.message}${allowed}`;
    }
    if (err.status === 404) {
      return `Not found: ${err.message}`;
    }
    if (err.status === 422) {
      return `Validation error (${err.code}): ${err.message}`;
    }
    return err.message;
  }
  return err instanceof Error ? err.message : "Unexpected request error.";
}

export interface AppState {
  currentRoute: string;

  // Dashboard
  dashboardTransactions: TransactionItem[];
  dashboardLoading: boolean;
  dashboardError: string | null;

  // Transactions & drawer
  filters: TransactionFilters;
  transactions: TransactionItem[];
  transactionsLoading: boolean;
  transactionsError: string | null;
  selectedTransactionId: number | null;
  selectedTransaction: TransactionItem | null;
  transactionEvents: TransactionEventItem[];
  transactionRootCause: RootCauseResult | null;
  drawerOpen: boolean;
  drawerLoading: boolean;
  drawerError: string | null;
  drawerEventsError: string | null;
  refundLoading: boolean;
  refundError: string | null;

  // Products & comparison
  products: ProductItem[];
  productsLoading: boolean;
  productsError: string | null;
  selectedProductIds: number[];
  comparisonOpen: boolean;
  comparisonResult: ProductCompareResult | null;
  comparisonLoading: boolean;
  comparisonError: string | null;

  // Reports
  reports: ReportItem[];
  reportsLoading: boolean;
  reportsError: string | null;
  activeReportId: number | null;
  reportDraft: GenerateReportParams;
  reportActionLoading: boolean;
  reportActionError: string | null;
  reportActionSuccess: string | null;

  // Intent clarification
  clarification: { question: string; options: string[] } | null;

  // Global intent workflow
  intentBarOpen: boolean;
  utterance: string;
  phase: IntentPhase;
  parsedPlan: import("../api/client").IntentParseResponse | null;
  workflow: WorkflowStep[];
  partialExecutablePrefix: string[];
  planBlocked: boolean;
  stepStatuses: Record<string, IntentStepStatus>;
  outcome: IntentOutcome | null;
  autoRun: boolean;
  demoPanelOpen: boolean;
  demoRole: UserRole;
  demoRoleError: string | null;
  demoForceApiFailure: boolean;
  demoForceVerifyFailure: boolean;
  forceFallbackParser: boolean;
  demoStepDelayMs: number;
  demoResetLoading: boolean;
  demoResetError: string | null;
  demoResetSuccess: string | null;
  demoResetVersion: number;
  currentWorkflowId: string | null;
  recoveryMessage: IntentRecoveryMessage | null;
  intentError: string | null;
  editingWorkflow: boolean;

  // Navigation sync
  setRouterNavigate: (fn: ((path: string) => void) | null) => void;
  syncRoute: (path: string) => void;
  navigate: (path: string) => void;

  // Actions
  loadDashboard: () => Promise<void>;
  loadTransactions: () => Promise<void>;
  setFilters: (partial: Partial<TransactionFilters>) => Promise<void>;
  resetFilters: () => Promise<void>;
  openTransaction: (id: number) => Promise<void>;
  closeDrawer: () => void;
  refundTransaction: (id: number) => Promise<void>;
  loadProducts: () => Promise<void>;
  selectProducts: (ids: number[]) => void;
  toggleProductSelection: (id: number) => void;
  openComparison: () => Promise<void>;
  closeComparison: () => void;
  loadReports: () => Promise<void>;
  setActiveReport: (id: number | null) => void;
  setReportDraft: (partial: Partial<GenerateReportParams>) => void;
  generateReport: (params?: GenerateReportParams) => Promise<void>;
  exportReport: (id: number) => Promise<void>;
  setClarification: (clarification: { question: string; options: string[] } | null) => void;
  clearClarification: () => void;
  openIntentBar: () => void;
  closeIntentBar: () => void;
  setUtterance: (utterance: string) => void;
  setIntentPhase: (phase: IntentPhase) => void;
  setParsedPlan: (plan: import("../api/client").IntentParseResponse | null) => void;
  setWorkflow: (workflow: WorkflowStep[]) => void;
  setPartialExecutablePrefix: (stepIds: string[]) => void;
  setPlanBlocked: (blocked: boolean) => void;
  setStepStatus: (stepId: string, status: IntentStepStatus) => void;
  setStepStatuses: (statuses: Record<string, IntentStepStatus>) => void;
  setIntentOutcome: (outcome: IntentOutcome | null) => void;
  setAutoRun: (enabled: boolean) => void;
  setDemoPanelOpen: (open: boolean) => void;
  setDemoRole: (role: UserRole) => void;
  setDemoRoleError: (message: string | null) => void;
  setDemoForceApiFailure: (enabled: boolean) => void;
  setDemoForceVerifyFailure: (enabled: boolean) => void;
  setForceFallbackParser: (enabled: boolean) => void;
  setDemoStepDelayMs: (delayMs: number) => void;
  resetDemoData: () => Promise<void>;
  setCurrentWorkflowId: (workflowId: string | null) => void;
  setRecoveryMessage: (message: IntentRecoveryMessage | null) => void;
  setIntentError: (message: string | null) => void;
  setEditingWorkflow: (editing: boolean) => void;
  updateWorkflowStepParams: (
    stepId: string,
    params: Record<string, unknown>
  ) => void;
  removeWorkflowStep: (stepId: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  currentRoute:
    typeof window !== "undefined" ? window.location.pathname || "/" : "/",

  dashboardTransactions: [],
  dashboardLoading: false,
  dashboardError: null,

  filters: { ...DEFAULT_TRANSACTION_FILTERS },
  transactions: [],
  transactionsLoading: false,
  transactionsError: null,
  selectedTransactionId: null,
  selectedTransaction: null,
  transactionEvents: [],
  transactionRootCause: null,
  drawerOpen: false,
  drawerLoading: false,
  drawerError: null,
  drawerEventsError: null,
  refundLoading: false,
  refundError: null,

  products: [],
  productsLoading: false,
  productsError: null,
  selectedProductIds: [],
  comparisonOpen: false,
  comparisonResult: null,
  comparisonLoading: false,
  comparisonError: null,

  reports: [],
  reportsLoading: false,
  reportsError: null,
  activeReportId: null,
  reportDraft: { period: "last_30_days", type: "summary" },
  reportActionLoading: false,
  reportActionError: null,
  reportActionSuccess: null,

  clarification: null,

  intentBarOpen: false,
  utterance: "",
  phase: "idle",
  parsedPlan: null,
  workflow: [],
  partialExecutablePrefix: [],
  planBlocked: false,
  stepStatuses: {},
  outcome: null,
  autoRun: false,
  demoPanelOpen: false,
  demoRole: "analyst",
  demoRoleError: null,
  demoForceApiFailure: false,
  demoForceVerifyFailure: false,
  forceFallbackParser: false,
  demoStepDelayMs: 500,
  demoResetLoading: false,
  demoResetError: null,
  demoResetSuccess: null,
  demoResetVersion: 0,
  currentWorkflowId: null,
  recoveryMessage: null,
  intentError: null,
  editingWorkflow: false,

  setRouterNavigate: (fn) => {
    routerNavigateFn = fn;
  },

  syncRoute: (path) => {
    if (get().currentRoute !== path) {
      set({ currentRoute: path });
    }
  },

  navigate: (path) => {
    set({ currentRoute: path });
    if (routerNavigateFn) {
      routerNavigateFn(path);
    }
  },

  loadDashboard: async () => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({ dashboardLoading: true, dashboardError: null });
    try {
      const items = await fetchTransactionsRequest(token, { limit: 200 });
      set({ dashboardTransactions: items, dashboardLoading: false });
    } catch (err) {
      set({
        dashboardLoading: false,
        dashboardError: handleApiFailure(err, get().navigate),
      });
    }
  },

  loadTransactions: async () => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({ transactionsLoading: true, transactionsError: null });
    try {
      const items = await fetchTransactionsRequest(token, get().filters);
      set({ transactions: items, transactionsLoading: false });
    } catch (err) {
      set({
        transactionsLoading: false,
        transactionsError: handleApiFailure(err, get().navigate),
      });
    }
  },

  setFilters: async (partial) => {
    set((state) => ({
      filters: { ...state.filters, ...partial },
    }));
    await get().loadTransactions();
  },

  resetFilters: async () => {
    set({ filters: { ...DEFAULT_TRANSACTION_FILTERS } });
    await get().loadTransactions();
  },

  openTransaction: async (id) => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({
      selectedTransactionId: id,
      drawerOpen: true,
      drawerLoading: true,
      drawerError: null,
      drawerEventsError: null,
      refundError: null,
      selectedTransaction: null,
      transactionEvents: [],
      transactionRootCause: null,
    });

    try {
      const tx = await fetchTransactionRequest(token, id);
      set({ selectedTransaction: tx });
    } catch (err) {
      set({
        drawerLoading: false,
        drawerError: handleApiFailure(err, get().navigate),
      });
      return;
    }

    const [eventsRes, rootCauseRes] = await Promise.allSettled([
      fetchTransactionEventsRequest(token, id),
      fetchTransactionRootCauseRequest(token, id),
    ]);

    let drawerEventsError: string | null = null;
    const events =
      eventsRes.status === "fulfilled" ? eventsRes.value : [];
    const rootCause =
      rootCauseRes.status === "fulfilled" ? rootCauseRes.value : null;

    if (eventsRes.status === "rejected") {
      drawerEventsError = handleApiFailure(eventsRes.reason, get().navigate);
    } else if (rootCauseRes.status === "rejected") {
      drawerEventsError = handleApiFailure(rootCauseRes.reason, get().navigate);
    }

    set({
      transactionEvents: events,
      transactionRootCause: rootCause,
      drawerEventsError,
      drawerLoading: false,
    });
  },

  closeDrawer: () => {
    set({
      drawerOpen: false,
      selectedTransactionId: null,
      selectedTransaction: null,
      transactionEvents: [],
      transactionRootCause: null,
      drawerError: null,
      drawerEventsError: null,
      refundError: null,
    });
  },

  refundTransaction: async (id) => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({ refundLoading: true, refundError: null });
    try {
      const updated = await refundTransactionRequest(token, id);
      set((state) => ({
        refundLoading: false,
        selectedTransaction:
          state.selectedTransaction?.id === id
            ? updated
            : state.selectedTransaction,
        transactions: state.transactions.map((tx) =>
          tx.id === id ? updated : tx
        ),
        dashboardTransactions: state.dashboardTransactions.map((tx) =>
          tx.id === id ? updated : tx
        ),
      }));
      // Refresh events and root cause after refunding if permitted
      const eventsRes = await Promise.allSettled([
        fetchTransactionEventsRequest(token, id),
        fetchTransactionRootCauseRequest(token, id),
      ]);
      if (eventsRes[0].status === "fulfilled") {
        set({ transactionEvents: eventsRes[0].value });
      }
      if (eventsRes[1].status === "fulfilled") {
        set({ transactionRootCause: eventsRes[1].value });
      }
    } catch (err) {
      set({
        refundLoading: false,
        refundError: handleApiFailure(err, get().navigate),
      });
    }
  },

  loadProducts: async () => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({ productsLoading: true, productsError: null });
    try {
      const items = await fetchProductsRequest(token);
      set({ products: items, productsLoading: false });
    } catch (err) {
      set({
        productsLoading: false,
        productsError: handleApiFailure(err, get().navigate),
      });
    }
  },

  selectProducts: (ids) => {
    const unique = Array.from(new Set(ids)).slice(0, 4);
    set({ selectedProductIds: unique, comparisonError: null });
  },

  toggleProductSelection: (id) => {
    const current = get().selectedProductIds;
    if (current.includes(id)) {
      get().selectProducts(current.filter((pid) => pid !== id));
    } else if (current.length < 4) {
      get().selectProducts([...current, id]);
    } else {
      set({
        comparisonError:
          "You can compare at most 4 products at a time. Deselect one first.",
      });
    }
  },

  openComparison: async () => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    const ids = get().selectedProductIds;
    set({
      comparisonOpen: true,
      comparisonLoading: true,
      comparisonError: null,
    });
    try {
      const result = await compareProductsRequest(token, ids);
      set({ comparisonResult: result, comparisonLoading: false });
    } catch (err) {
      set({
        comparisonResult: null,
        comparisonLoading: false,
        comparisonError: handleApiFailure(err, get().navigate),
      });
    }
  },

  closeComparison: () => {
    set({
      comparisonOpen: false,
      comparisonResult: null,
      comparisonError: null,
    });
  },

  loadReports: async () => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({ reportsLoading: true, reportsError: null });
    try {
      const items = await fetchReportsRequest(token);
      set((state) => ({
        reports: items,
        reportsLoading: false,
        activeReportId:
          state.activeReportId && items.some((r) => r.id === state.activeReportId)
            ? state.activeReportId
            : (items[0]?.id ?? null),
      }));
    } catch (err) {
      set({
        reports: [],
        reportsLoading: false,
        reportsError: handleApiFailure(err, get().navigate),
      });
    }
  },

  setActiveReport: (id) => {
    set({
      activeReportId: id,
      reportActionError: null,
      reportActionSuccess: null,
    });
  },

  setReportDraft: (partial) => {
    set((state) => ({
      reportDraft: { ...state.reportDraft, ...partial },
      reportActionError: null,
      reportActionSuccess: null,
    }));
  },

  generateReport: async (params) => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    const payload = params ?? get().reportDraft;
    set({
      reportActionLoading: true,
      reportActionError: null,
      reportActionSuccess: null,
    });
    try {
      const created = await generateReportRequest(token, payload);
      set((state) => ({
        reports: [created, ...state.reports],
        activeReportId: created.id,
        reportActionLoading: false,
        reportActionSuccess: `Generated "${created.name}".`,
      }));
    } catch (err) {
      set({
        reportActionLoading: false,
        reportActionError: handleApiFailure(err, get().navigate),
      });
    }
  },

  exportReport: async (id) => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({
      reportActionLoading: true,
      reportActionError: null,
      reportActionSuccess: null,
    });
    try {
      const { blob, filename } = await exportReportCsvRequest(token, id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      set({
        reportActionLoading: false,
        reportActionSuccess: `Exported ${filename}.`,
      });
    } catch (err) {
      set({
        reportActionLoading: false,
        reportActionError: handleApiFailure(err, get().navigate),
      });
    }
  },

  setClarification: (clarification) => {
    set({ clarification });
  },

  clearClarification: () => {
    set({ clarification: null });
  },

  openIntentBar: () => set({ intentBarOpen: true }),

  closeIntentBar: () => set({ intentBarOpen: false }),

  setUtterance: (utterance) => set({ utterance }),

  setIntentPhase: (phase) => set({ phase }),

  setParsedPlan: (parsedPlan) => set({ parsedPlan }),

  setWorkflow: (workflow) => set({ workflow }),

  setPartialExecutablePrefix: (partialExecutablePrefix) =>
    set({ partialExecutablePrefix }),

  setPlanBlocked: (planBlocked) => set({ planBlocked }),

  setStepStatus: (stepId, status) =>
    set((state) => ({
      stepStatuses: { ...state.stepStatuses, [stepId]: status },
    })),

  setStepStatuses: (stepStatuses) => set({ stepStatuses }),

  setIntentOutcome: (outcome) => set({ outcome }),

  setAutoRun: (autoRun) => set({ autoRun }),

  setDemoPanelOpen: (demoPanelOpen) => set({ demoPanelOpen }),

  setDemoRole: (demoRole) => set({ demoRole, demoRoleError: null }),

  setDemoRoleError: (demoRoleError) => set({ demoRoleError }),

  setDemoForceApiFailure: (demoForceApiFailure) =>
    set({ demoForceApiFailure }),

  setDemoForceVerifyFailure: (demoForceVerifyFailure) =>
    set({ demoForceVerifyFailure }),

  setForceFallbackParser: (forceFallbackParser) =>
    set({ forceFallbackParser }),

  setDemoStepDelayMs: (demoStepDelayMs) =>
    set({ demoStepDelayMs: Math.max(0, Math.min(1500, demoStepDelayMs)) }),

  resetDemoData: async () => {
    const token = getTokenOrRedirect(get().navigate);
    if (!token) return;

    set({ demoResetLoading: true, demoResetError: null, demoResetSuccess: null });
    try {
      const result = await resetDemoRequest(token);
      set({
        dashboardLoading: false,
        dashboardError: null,
        dashboardTransactions: [],
        transactionsLoading: false,
        transactionsError: null,
        transactions: [],
        filters: { ...DEFAULT_TRANSACTION_FILTERS },
        selectedTransactionId: null,
        selectedTransaction: null,
        transactionEvents: [],
        transactionRootCause: null,
        drawerOpen: false,
        drawerLoading: false,
        drawerError: null,
        drawerEventsError: null,
        refundLoading: false,
        refundError: null,
        products: [],
        productsLoading: false,
        productsError: null,
        selectedProductIds: [],
        comparisonOpen: false,
        comparisonLoading: false,
        comparisonResult: null,
        comparisonError: null,
        reports: [],
        reportsLoading: false,
        reportsError: null,
        activeReportId: null,
        reportActionLoading: false,
        reportActionError: null,
        reportActionSuccess: null,
        demoResetVersion: get().demoResetVersion + 1,
      });
      await Promise.all([
        get().loadDashboard(),
        get().loadTransactions(),
        get().loadProducts(),
        get().loadReports(),
      ]);
      set({
        demoResetLoading: false,
        demoResetSuccess: `Demo data reset (${result.seed.transactions} transactions, ${result.seed.products} products).`,
      });
    } catch (err) {
      set({
        demoResetLoading: false,
        demoResetError: handleApiFailure(err, get().navigate),
      });
    }
  },

  setCurrentWorkflowId: (currentWorkflowId) => set({ currentWorkflowId }),

  setRecoveryMessage: (recoveryMessage) => set({ recoveryMessage }),

  setIntentError: (intentError) => set({ intentError }),

  setEditingWorkflow: (editingWorkflow) => set({ editingWorkflow }),

  updateWorkflowStepParams: (stepId, params) =>
    set((state) => ({
      workflow: state.workflow.map((step) =>
        step.stepId === stepId ? { ...step, params: { ...params } } : step
      ),
    })),

  removeWorkflowStep: (stepId) =>
    set((state) => ({
      workflow: state.workflow.filter((step) => step.stepId !== stepId),
    })),
}));

export const appStore = useAppStore;
