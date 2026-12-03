import { describe, expect, it } from "vitest";
import { create } from "zustand";
import {
  type AppState,
  DEFAULT_TRANSACTION_FILTERS,
} from "../store/useAppStore";
import {
  type ActionStore,
  type JsonSchemaProperty,
  actionList,
  actionRegistry,
} from "./registry";

const ALL_PERMISSIONS = new Set<string>([
  "view_transactions",
  "view_products",
  "compare_products",
  "view_failure_details",
  "filter_advanced",
  "view_reports",
  "export_report",
  "refund_transaction",
  "create_report",
]);

const EXPECTED_ACTION_IDS = [
  "navigate_to",
  "filter_transactions",
  "find_failed_transactions",
  "open_transaction",
  "get_root_cause",
  "find_related_events",
  "select_products",
  "compare_products",
  "generate_report",
  "export_report",
  "refund_transaction",
  "ask_clarification",
];

const VALID_JSON_SCHEMA_TYPES = new Set([
  "string",
  "number",
  "integer",
  "boolean",
  "array",
  "object",
]);

function validateJsonSchemaProperty(prop: JsonSchemaProperty, path: string): void {
  expect(prop.type, `${path} missing type`).toBeDefined();
  expect(
    VALID_JSON_SCHEMA_TYPES.has(prop.type as string),
    `${path} has invalid type ${prop.type}`
  ).toBe(true);

  if (prop.enum !== undefined) {
    expect(Array.isArray(prop.enum), `${path}.enum must be array`).toBe(true);
    expect(prop.enum.length, `${path}.enum must not be empty`).toBeGreaterThan(0);
  }
  if (prop.type === "array") {
    expect(prop.items, `${path} array missing items`).toBeDefined();
    if (prop.items) {
      validateJsonSchemaProperty(prop.items, `${path}.items`);
    }
  }
}

function createTestStore() {
  const sampleProducts = [
    {
      id: 1,
      name: "Cloud Gateway",
      category: "Infrastructure",
      price: 499,
      rating: 4.8,
      stock: 100,
      features: ["Failover"],
    },
    {
      id: 2,
      name: "Fraud Shield",
      category: "Security",
      price: 299,
      rating: 4.9,
      stock: 50,
      features: ["Velocity"],
    },
    {
      id: 3,
      name: "Payout API",
      category: "Payments",
      price: 199,
      rating: 4.7,
      stock: 200,
      features: ["Multi-currency"],
    },
  ];

  const sampleSuccessTx = {
    id: 10,
    customer: "Northstar Logistics",
    merchant: "Stripe Gateway US",
    amount: 499,
    currency: "USD",
    status: "success" as const,
    failure_code: null,
    created_at: "2026-12-01T10:00:00Z",
    product_id: 1,
  };

  const sampleFailedTx = {
    id: 1,
    customer: "Acme Corp",
    merchant: "Stripe Gateway EU",
    amount: 2499,
    currency: "USD",
    status: "failed" as const,
    failure_code: "GATEWAY_TIMEOUT",
    created_at: "2026-12-02T10:00:00Z",
    product_id: 1,
  };

  return create<AppState>((set, get) => ({
    currentRoute: "/",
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

    setRouterNavigate: () => {},
    syncRoute: (path) => set({ currentRoute: path }),
    navigate: (path) => set({ currentRoute: path }),

    loadDashboard: async () => {
      set({ dashboardTransactions: [sampleFailedTx, sampleSuccessTx] });
    },

    loadTransactions: async () => {
      const f = get().filters;
      const all = [sampleFailedTx, sampleSuccessTx].filter(
        (tx) => !f.status || tx.status === f.status
      );
      set({ transactions: all, transactionsLoading: false, transactionsError: null });
    },

    setFilters: async (partial) => {
      set((s) => ({ filters: { ...s.filters, ...partial } }));
      await get().loadTransactions();
    },

    resetFilters: async () => {
      set({ filters: { ...DEFAULT_TRANSACTION_FILTERS } });
      await get().loadTransactions();
    },

    openTransaction: async (id) => {
      const tx = id === 10 ? sampleSuccessTx : { ...sampleFailedTx, id };
      set({
        selectedTransactionId: id,
        selectedTransaction: tx,
        drawerOpen: true,
        drawerLoading: false,
        drawerError: null,
        drawerEventsError: null,
        transactionEvents: [
          {
            id: 1,
            transaction_id: id,
            type: "payment_initiated",
            message: "Initiated",
            timestamp: "2026-12-02T10:00:00Z",
          },
        ],
        transactionRootCause: {
          cause: "Gateway timed out",
          evidence: ["[gateway_timeout] HTTP 504"],
          suggested_resolution: "Retry with failover",
        },
      });
    },

    closeDrawer: () =>
      set({
        drawerOpen: false,
        selectedTransactionId: null,
        selectedTransaction: null,
        transactionEvents: [],
        transactionRootCause: null,
      }),

    refundTransaction: async (id) => {
      const current = get().selectedTransaction;
      const refunded = {
        ...(current ?? sampleSuccessTx),
        id,
        status: "refunded" as const,
      };
      set({
        selectedTransaction: refunded,
        refundLoading: false,
        refundError: null,
      });
    },

    loadProducts: async () => {
      set({ products: sampleProducts, productsLoading: false, productsError: null });
    },

    selectProducts: (ids) => {
      set({ selectedProductIds: Array.from(new Set(ids)).slice(0, 4) });
    },

    toggleProductSelection: (id) => {
      const curr = get().selectedProductIds;
      get().selectProducts(
        curr.includes(id) ? curr.filter((x) => x !== id) : [...curr, id]
      );
    },

    openComparison: async () => {
      const selected = sampleProducts.filter((p) =>
        get().selectedProductIds.includes(p.id)
      );
      set({
        comparisonOpen: true,
        comparisonLoading: false,
        comparisonError: null,
        comparisonResult: {
          products: selected,
          lowest_price_id: selected[selected.length - 1]?.id ?? 1,
          highest_rated_id: selected[0]?.id ?? 1,
          price_range: { min: 199, max: 499 },
        },
      });
    },

    closeComparison: () =>
      set({ comparisonOpen: false, comparisonResult: null }),

    loadReports: async () => {},

    setActiveReport: (id) => set({ activeReportId: id }),

    setReportDraft: (partial) =>
      set((s) => ({ reportDraft: { ...s.reportDraft, ...partial } })),

    generateReport: async (params) => {
      const p = params ?? get().reportDraft;
      const created = {
        id: 99,
        name: `${p.type} (${p.period})`,
        period: p.period,
        created_by: 3,
        created_at: "2026-12-03T10:00:00Z",
        data: { total_transactions: 200 },
      };
      set((s) => ({
        reports: [created, ...s.reports],
        activeReportId: created.id,
        reportActionLoading: false,
        reportActionError: null,
        reportActionSuccess: `Generated "${created.name}".`,
      }));
    },

    exportReport: async (id) => {
      set({
        reportActionLoading: false,
        reportActionError: null,
        reportActionSuccess: `Exported report-${id}.csv.`,
      });
    },

    setClarification: (clarification) => set({ clarification }),
    clearClarification: () => set({ clarification: null }),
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
    setDemoRole: (demoRole) => set({ demoRole }),
    setDemoRoleError: (demoRoleError) => set({ demoRoleError }),
    setDemoForceApiFailure: (demoForceApiFailure) =>
      set({ demoForceApiFailure }),
    setDemoForceVerifyFailure: (demoForceVerifyFailure) =>
      set({ demoForceVerifyFailure }),
    setForceFallbackParser: (forceFallbackParser) =>
      set({ forceFallbackParser }),
    setDemoStepDelayMs: (demoStepDelayMs) => set({ demoStepDelayMs }),
    resetDemoData: async () => {},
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
}

describe("Action Registry", () => {
  it("registers all expected actions with required fields", () => {
    expect(Object.keys(actionRegistry).sort()).toEqual(
      [...EXPECTED_ACTION_IDS].sort()
    );

    for (const action of actionList) {
      expect(typeof action.id).toBe("string");
      expect(action.id.length).toBeGreaterThan(0);
      expect(typeof action.description).toBe("string");
      expect(action.description.length).toBeGreaterThan(0);
      expect(typeof action.params).toBe("object");
      expect(
        action.requiredPermission === null ||
          typeof action.requiredPermission === "string"
      ).toBe(true);
      expect(Array.isArray(action.preconditions)).toBe(true);
      expect(typeof action.effect).toBe("function");
      expect(typeof action.verify).toBe("function");
      expect(typeof action.estimatedCost).toBe("number");
    }
  });

  it("uses only valid permission names from PERMISSIONS", () => {
    for (const action of actionList) {
      if (action.requiredPermission !== null) {
        expect(
          ALL_PERMISSIONS.has(action.requiredPermission),
          `Unknown permission '${action.requiredPermission}' on '${action.id}'`
        ).toBe(true);
      }
    }
  });

  it("references only registered actions in precondition providedBy", () => {
    for (const action of actionList) {
      for (const pre of action.preconditions) {
        expect(typeof pre.requires).toBe("string");
        if (pre.providedBy !== undefined) {
          expect(Array.isArray(pre.providedBy)).toBe(true);
          expect(pre.providedBy.length).toBeGreaterThan(0);
          for (const providerId of pre.providedBy) {
            expect(
              actionRegistry[providerId],
              `Unknown providedBy '${providerId}' on '${action.id}'`
            ).toBeDefined();
          }
        }
      }
    }
  });

  it("defines valid JSON Schema objects for every action params", () => {
    for (const action of actionList) {
      const schema = action.params;
      expect(schema.type).toBe("object");
      expect(typeof schema.properties).toBe("object");

      if (schema.required !== undefined) {
        expect(Array.isArray(schema.required)).toBe(true);
        for (const reqKey of schema.required) {
          expect(
            schema.properties[reqKey],
            `Required field '${reqKey}' missing from properties of '${action.id}'`
          ).toBeDefined();
        }
      }

      for (const [propName, propDef] of Object.entries(schema.properties)) {
        validateJsonSchemaProperty(propDef, `${action.id}.params.${propName}`);
      }
    }
  });

  it("verify() returns false before effect() and true after effect() for every action", async () => {
    const cases: Array<{
      id: string;
      params: Record<string, unknown>;
      setup?: (store: ActionStore) => Promise<void>;
    }> = [
      { id: "navigate_to", params: { path: "/transactions" } },
      {
        id: "filter_transactions",
        params: { status: "success", merchant: "Stripe" },
      },
      {
        id: "find_failed_transactions",
        params: { date_from: "2026-11-01", merchant: "Stripe" },
      },
      { id: "open_transaction", params: { id: 1 } },
      {
        id: "get_root_cause",
        params: { id: 1 },
      },
      {
        id: "find_related_events",
        params: { id: 1 },
      },
      { id: "select_products", params: { ids: [1, 2, 3] } },
      {
        id: "compare_products",
        params: {},
        setup: async (store) => {
          await actionRegistry.select_products.effect({ ids: [1, 2] }, store);
        },
      },
      {
        id: "generate_report",
        params: { period: "last_30_days", type: "summary" },
      },
      {
        id: "export_report",
        params: { id: 99 },
      },
      {
        id: "refund_transaction",
        params: { id: 10 },
      },
      {
        id: "ask_clarification",
        params: {
          question: "Which transaction do you want to inspect?",
          options: ["Transaction #1", "Transaction #2"],
        },
      },
    ];

    expect(cases.map((c) => c.id).sort()).toEqual(
      [...EXPECTED_ACTION_IDS].sort()
    );

    for (const testCase of cases) {
      const store = createTestStore();
      if (testCase.setup) {
        await testCase.setup(store);
      }

      const action = actionRegistry[testCase.id];
      expect(
        action.verify(store.getState(), testCase.params),
        `${testCase.id} verify() should be false before effect()`
      ).toBe(false);

      const result = await action.effect(testCase.params, store);
      expect(result.ok, `${testCase.id} effect() should succeed`).toBe(true);

      expect(
        action.verify(store.getState(), testCase.params),
        `${testCase.id} verify() should be true after effect()`
      ).toBe(true);
    }
  });
});
