import sharedRegistry from "../../../shared/registry.json";
import { type AppState, DEFAULT_TRANSACTION_FILTERS } from "../store/useAppStore";
import { type ProductItem, type TransactionFilters } from "../api/client";

export interface JsonSchemaProperty {
  type?: string;
  enum?: readonly unknown[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaProperty;
  description?: string;
}

export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, JsonSchemaProperty>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ActionPrecondition {
  requires: string;
  equals?: unknown;
  minCount?: number;
  maxCount?: number;
  providedBy?: string[];
}

export interface ActionResult {
  ok: boolean;
  kind?: "success" | "empty";
  code?: string;
  message?: string;
  error?: string;
  data?: unknown;
}

export interface ActionStore {
  getState: () => AppState;
}

export interface SharedActionMetadata {
  id: string;
  description: string;
  params: JsonSchemaObject;
  requiredPermission: string | null;
  preconditions: ActionPrecondition[];
  estimatedCost: number;
  optional?: boolean;
}

export interface ActionDefinition<TParams = Record<string, unknown>>
  extends SharedActionMetadata {
  effect: (params: TParams, store: ActionStore) => Promise<ActionResult>;
  verify: (state: AppState, params: TParams) => boolean;
  undo?: (
    params: TParams,
    store: ActionStore,
    prevState: AppState
  ) => Promise<void> | void;
}

interface ActionImplementation<TParams = Record<string, any>> {
  effect: (params: TParams, store: ActionStore) => Promise<ActionResult>;
  verify: (state: AppState, params: TParams) => boolean;
  undo?: (
    params: TParams,
    store: ActionStore,
    prevState: AppState
  ) => Promise<void> | void;
}

function defineImpl<TParams>(
  impl: ActionImplementation<TParams>
): ActionImplementation<Record<string, unknown>> {
  return impl as ActionImplementation<Record<string, unknown>>;
}

function buildFilterPatch(
  params: Record<string, unknown>
): Partial<TransactionFilters> {
  const patch: Partial<TransactionFilters> = {};
  if (typeof params.status === "string") patch.status = params.status;
  if (typeof params.date_from === "string") patch.date_from = params.date_from;
  if (typeof params.date_to === "string") patch.date_to = params.date_to;
  if (params.min_amount !== undefined) patch.min_amount = String(params.min_amount);
  if (params.max_amount !== undefined) patch.max_amount = String(params.max_amount);
  if (typeof params.merchant === "string") patch.merchant = params.merchant;
  if (typeof params.search === "string") patch.search = params.search;
  if (typeof params.limit === "number") patch.limit = params.limit;
  return patch;
}

function sortProducts(
  products: ProductItem[],
  sortBy: string,
  category?: string
): ProductItem[] {
  const filtered = category
    ? products.filter(
        (p) => p.category.toLowerCase() === category.trim().toLowerCase()
      )
    : [...products];

  if (sortBy === "price_asc") {
    return filtered.sort((a, b) => a.price - b.price || a.id - b.id);
  }
  if (sortBy === "price_desc") {
    return filtered.sort((a, b) => b.price - a.price || a.id - b.id);
  }
  return filtered.sort((a, b) => b.rating - a.rating || a.id - b.id);
}

const implementations: Record<string, ActionImplementation<Record<string, unknown>>> = {
  navigate_to: defineImpl<{ path: string }>({
    effect: async (params, store) => {
      store.getState().navigate(params.path);
      return { ok: true, message: `Navigated to ${params.path}` };
    },
    verify: (state, params) => state.currentRoute === params.path,
    undo: (_params, store, prevState) => {
      store.getState().navigate(prevState.currentRoute);
    },
  }),

  filter_transactions: defineImpl<Record<string, unknown>>({
    effect: async (params, store) => {
      const patch = buildFilterPatch(params);
      await store.getState().setFilters(patch);
      const next = store.getState();
      if (next.transactionsError) {
        return { ok: false, error: next.transactionsError };
      }
      return {
        ok: true,
        kind: next.transactions.length === 0 ? "empty" : "success",
        message:
          next.transactions.length === 0
            ? "No transactions matched these filters."
            : `Filtered ${next.transactions.length} transaction(s)`,
        data: next.transactions,
      };
    },
    verify: (state, params) => {
      if (state.transactionsLoading || state.transactionsError !== null) {
        return false;
      }
      const patch = buildFilterPatch(params);
      return (Object.keys(patch) as (keyof TransactionFilters)[]).every(
        (key) => state.filters[key] === patch[key]
      );
    },
    undo: async (_params, store, prevState) => {
      await store.getState().setFilters(prevState.filters);
    },
  }),

  find_failed_transactions: defineImpl<Record<string, unknown>>({
    effect: async (params, store) => {
      const patch: Partial<TransactionFilters> = {
        ...DEFAULT_TRANSACTION_FILTERS,
        ...buildFilterPatch(params),
        status: "failed",
      };
      await store.getState().setFilters(patch);
      const next = store.getState();
      if (next.transactionsError) {
        return { ok: false, error: next.transactionsError };
      }
      return {
        ok: true,
        kind: next.transactions.length === 0 ? "empty" : "success",
        message:
          next.transactions.length === 0
            ? "No failed transactions matched these filters."
            : `Found ${next.transactions.length} failed transaction(s)`,
        data: next.transactions,
      };
    },
    verify: (state, params) => {
      if (
        state.transactionsLoading ||
        state.transactionsError !== null ||
        state.filters.status !== "failed"
      ) {
        return false;
      }
      const patch = buildFilterPatch(params);
      return (Object.keys(patch) as (keyof TransactionFilters)[]).every(
        (key) => state.filters[key] === patch[key]
      );
    },
    undo: async (_params, store, prevState) => {
      await store.getState().setFilters(prevState.filters);
    },
  }),

  open_transaction: defineImpl<{ id: number }>({
    effect: async (params, store) => {
      await store.getState().openTransaction(params.id);
      const next = store.getState();
      if (next.drawerError) {
        return { ok: false, error: next.drawerError };
      }
      return {
        ok: true,
        message: `Opened transaction #${params.id}`,
        data: next.selectedTransaction,
      };
    },
    verify: (state, params) =>
      state.drawerOpen === true &&
      state.selectedTransactionId === params.id &&
      state.selectedTransaction?.id === params.id &&
      state.drawerError === null,
    undo: (_params, store) => {
      store.getState().closeDrawer();
    },
  }),

  get_root_cause: defineImpl<{ id?: number }>({
    effect: async (params, store) => {
      const targetId = params.id ?? store.getState().selectedTransactionId;
      if (targetId === null) {
        return { ok: false, error: "No transaction selected." };
      }
      if (
        store.getState().selectedTransactionId !== targetId ||
        store.getState().transactionRootCause === null
      ) {
        await store.getState().openTransaction(targetId);
      }
      const next = store.getState();
      const err = next.drawerError ?? next.drawerEventsError;
      if (err) {
        return { ok: false, error: err };
      }
      return {
        ok: true,
        message: next.transactionRootCause?.cause ?? "Root cause loaded",
        data: next.transactionRootCause,
      };
    },
    verify: (state, params) =>
      state.drawerOpen === true &&
      state.selectedTransactionId !== null &&
      (params.id === undefined || state.selectedTransactionId === params.id) &&
      state.transactionRootCause !== null &&
      state.drawerError === null &&
      state.drawerEventsError === null,
  }),

  find_related_events: defineImpl<{ id?: number }>({
    effect: async (params, store) => {
      const targetId = params.id ?? store.getState().selectedTransactionId;
      if (targetId === null) {
        return { ok: false, error: "No transaction selected." };
      }
      if (
        store.getState().selectedTransactionId !== targetId ||
        store.getState().transactionEvents.length === 0
      ) {
        await store.getState().openTransaction(targetId);
      }
      const next = store.getState();
      const err = next.drawerError ?? next.drawerEventsError;
      if (err) {
        return { ok: false, error: err };
      }
      return {
        ok: true,
        message: `Loaded ${next.transactionEvents.length} event(s)`,
        data: next.transactionEvents,
      };
    },
    verify: (state, params) =>
      state.drawerOpen === true &&
      state.selectedTransactionId !== null &&
      (params.id === undefined || state.selectedTransactionId === params.id) &&
      state.transactionEvents.length > 0 &&
      state.drawerError === null &&
      state.drawerEventsError === null,
  }),

  select_products: defineImpl<{
    ids?: number[];
    topN?: number;
    sortBy?: string;
    category?: string;
  }>({
    effect: async (params, store) => {
      if (store.getState().products.length === 0) {
        await store.getState().loadProducts();
      }
      const afterLoad = store.getState();
      if (afterLoad.productsError) {
        return { ok: false, error: afterLoad.productsError };
      }

      let chosenIds: number[];
      if (Array.isArray(params.ids) && params.ids.length > 0) {
        chosenIds = params.ids;
      } else {
        const ranked = sortProducts(
          afterLoad.products,
          params.sortBy ?? "rating",
          params.category
        );
        chosenIds = ranked.slice(0, params.topN ?? 3).map((p) => p.id);
      }

      store.getState().selectProducts(chosenIds);
      return {
        ok: true,
        message: `Selected ${store.getState().selectedProductIds.length} product(s)`,
        data: store.getState().selectedProductIds,
      };
    },
    verify: (state, params) => {
      if (state.productsError !== null) return false;
      if (Array.isArray(params.ids) && params.ids.length > 0) {
        const expected = Array.from(new Set(params.ids)).slice(0, 4);
        return (
          state.selectedProductIds.length === expected.length &&
          expected.every((id) => state.selectedProductIds.includes(id))
        );
      }
      return state.selectedProductIds.length >= 1;
    },
    undo: (_params, store, prevState) => {
      store.getState().selectProducts(prevState.selectedProductIds);
    },
  }),

  compare_products: defineImpl<Record<string, unknown>>({
    effect: async (_params, store) => {
      await store.getState().openComparison();
      const next = store.getState();
      if (next.comparisonError) {
        return { ok: false, error: next.comparisonError };
      }
      return {
        ok: true,
        message: `Comparing ${next.comparisonResult?.products.length ?? 0} product(s)`,
        data: next.comparisonResult,
      };
    },
    verify: (state) =>
      state.comparisonOpen === true &&
      state.comparisonLoading === false &&
      state.comparisonError === null &&
      state.comparisonResult !== null &&
      state.comparisonResult.products.length >= 2,
    undo: (_params, store) => {
      store.getState().closeComparison();
    },
  }),

  generate_report: defineImpl<{ period: string; type: string }>({
    effect: async (params, store) => {
      store.getState().setReportDraft(params);
      await store.getState().generateReport(params);
      const next = store.getState();
      if (next.reportActionError) {
        return { ok: false, error: next.reportActionError };
      }
      return {
        ok: true,
        message: next.reportActionSuccess ?? "Report generated",
        data: next.reports.find((r) => r.id === next.activeReportId) ?? null,
      };
    },
    verify: (state, params) =>
      state.reportActionLoading === false &&
      state.reportActionError === null &&
      state.activeReportId !== null &&
      state.reports.some(
        (r) => r.id === state.activeReportId && r.period === params.period
      ),
  }),

  export_report: defineImpl<{ id?: number }>({
    effect: async (params, store) => {
      const targetId = params.id ?? store.getState().activeReportId;
      if (targetId === null) {
        return { ok: false, error: "No active report selected." };
      }
      store.getState().setActiveReport(targetId);
      await store.getState().exportReport(targetId);
      const next = store.getState();
      if (next.reportActionError) {
        return { ok: false, error: next.reportActionError };
      }
      return {
        ok: true,
        message: next.reportActionSuccess ?? `Exported report #${targetId}`,
      };
    },
    verify: (state, params) =>
      state.reportActionLoading === false &&
      state.reportActionError === null &&
      (params.id === undefined || state.activeReportId === params.id) &&
      (state.reportActionSuccess?.startsWith("Exported ") ?? false),
  }),

  refund_transaction: defineImpl<{ id?: number }>({
    effect: async (params, store) => {
      const targetId = params.id ?? store.getState().selectedTransactionId;
      if (targetId === null) {
        return { ok: false, error: "No transaction selected." };
      }
      await store.getState().refundTransaction(targetId);
      const next = store.getState();
      if (next.refundError) {
        return { ok: false, error: next.refundError };
      }
      return {
        ok: true,
        message: `Refunded transaction #${targetId}`,
        data: next.selectedTransaction,
      };
    },
    verify: (state, params) =>
      state.refundLoading === false &&
      state.refundError === null &&
      state.selectedTransaction !== null &&
      (params.id === undefined || state.selectedTransaction.id === params.id) &&
      state.selectedTransaction.status === "refunded",
  }),

  ask_clarification: defineImpl<{ question: string; options: string[] }>({
    effect: async (params, store) => {
      store.getState().setClarification({
        question: params.question,
        options: params.options,
      });
      return {
        ok: true,
        message: params.question,
        data: params,
      };
    },
    verify: (state, params) =>
      state.clarification !== null &&
      state.clarification.question === params.question &&
      state.clarification.options.length === params.options.length,
    undo: (_params, store) => {
      store.getState().clearClarification();
    },
  }),
};

const sharedDefinitions = sharedRegistry as SharedActionMetadata[];

export const actionList: ActionDefinition[] = sharedDefinitions.map((meta) => {
  const impl = implementations[meta.id];
  if (!impl) {
    throw new Error(`Missing frontend implementation for action '${meta.id}'.`);
  }
  return {
    ...meta,
    ...impl,
  };
});

export const actionRegistry: Record<string, ActionDefinition> = Object.fromEntries(
  actionList.map((action) => [action.id, action])
);

export function getAction(id: string): ActionDefinition | undefined {
  return actionRegistry[id];
}
