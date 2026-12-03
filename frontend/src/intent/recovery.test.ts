import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type IntentParseResponse,
  type IntentPlanResponse,
  type IntentStep,
} from "../api/client";
import { appStore, DEFAULT_TRANSACTION_FILTERS } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { actionRegistry, type ActionResult } from "./registry";
import {
  runWorkflow,
  WorkflowEventEmitter,
  type WorkflowStep,
} from "./executor";
import { createRecoveryHandler } from "./recovery";

function step(
  action: string,
  params: Record<string, unknown>,
  stepId = `step-${action}`
): WorkflowStep {
  return {
    stepId,
    action,
    params,
    status: "allowed",
    reason: "Test recovery step.",
    requiredPermission: null,
  };
}

function replanResponse(steps: IntentStep[]): IntentParseResponse {
  return {
    intent: "Test recovery",
    confidence: 0.8,
    source: "fallback",
    steps,
    needs_clarification: false,
    clarification_question: null,
    missing_params: [],
  };
}

function planResponse(steps: IntentStep[]): IntentPlanResponse {
  const workflow = steps.map((item, index) => ({
    stepId: `step-${index + 1}`,
    ...item,
    status: "allowed" as const,
    requiredPermission: null,
  }));
  return {
    workflow,
    blocked: false,
    partial_executable_prefix: workflow.map((item) => item.stepId),
    summary: `${steps.length} step(s) ready.`,
    needs_clarification: false,
    missing_params: [],
    clarification_question: null,
  };
}

function setDrawerOpenFor(id: number): void {
  appStore.setState({
    selectedTransactionId: id,
    selectedTransaction: {
      id,
      customer: "Example Customer",
      merchant: "Stripe",
      amount: 25,
      currency: "USD",
      status: "failed",
      failure_code: "GATEWAY_TIMEOUT",
      created_at: "2026-12-01T10:00:00Z",
      product_id: 1,
    },
    drawerOpen: true,
    drawerLoading: false,
    drawerError: null,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  appStore.setState({
    currentRoute: "/",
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
    clarification: null,
  });
  useAuthStore.setState({
    token: "test-token",
    user: {
      id: 1,
      name: "Test User",
      email: "test@example.com",
      role: "admin",
      permissions: [],
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("workflow recovery", () => {
  it("retries a transient failure once and succeeds", async () => {
    const action = actionRegistry.navigate_to;
    const originalEffect = action.effect;
    const effect = vi
      .spyOn(action, "effect")
      .mockRejectedValueOnce({ code: "UPSTREAM_DOWN", message: "Try again." })
      .mockImplementation((params, store) => originalEffect(params, store));
    const handler = createRecoveryHandler({ utterance: "Open transactions" });

    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      { stepDelayMs: 0, onFailure: handler, store: appStore }
    );

    expect(effect).toHaveBeenCalledTimes(2);
    expect(result.outcome).toBe("success");
    expect(appStore.getState().currentRoute).toBe("/transactions");
  });

  it("does not retry or replan a permission error", async () => {
    const effect = vi
      .spyOn(actionRegistry.navigate_to, "effect")
      .mockRejectedValue({ code: "PERMISSION_DENIED", message: "Forbidden." });
    const requestReplan = vi.fn(async () => replanResponse([]));
    const result = await runWorkflow(
      [step("navigate_to", { path: "/reports" })],
      {
        stepDelayMs: 0,
        store: appStore,
        onFailure: createRecoveryHandler({
          utterance: "Open reports",
          requestReplan,
        }),
      }
    );

    expect(effect).toHaveBeenCalledOnce();
    expect(requestReplan).not.toHaveBeenCalled();
    expect(result.steps[0].status).toBe("failed");
  });

  it("replans after the initial attempt and one retry fail", async () => {
    const action = actionRegistry.navigate_to;
    const originalEffect = action.effect;
    const effect = vi
      .spyOn(action, "effect")
      .mockRejectedValueOnce({ code: "UPSTREAM_DOWN", message: "Unavailable." })
      .mockRejectedValueOnce({ code: "UPSTREAM_DOWN", message: "Unavailable." })
      .mockImplementation((params, store) => originalEffect(params, store));
    const replacement = [
      { action: "navigate_to", params: { path: "/products" }, reason: "Use products." },
    ];
    const requestReplan = vi.fn(async () => replanResponse(replacement));
    const requestPlan = vi.fn(async () => planResponse(replacement));

    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      {
        stepDelayMs: 0,
        store: appStore,
        onFailure: createRecoveryHandler({
          utterance: "Open products",
          requestReplan,
          requestPlan,
        }),
      }
    );

    expect(effect).toHaveBeenCalledTimes(3);
    expect(requestReplan).toHaveBeenCalledOnce();
    expect(requestPlan).toHaveBeenCalledOnce();
    expect(appStore.getState().currentRoute).toBe("/products");
    expect(result.steps.map((item) => item.status)).toEqual(["failed", "success"]);
    expect(result.outcome).toBe("success");
  });

  it("limits replanning to once for the workflow", async () => {
    const navigation = actionRegistry.navigate_to;
    const originalNavigate = navigation.effect;
    vi.spyOn(navigation, "effect")
      .mockRejectedValueOnce({ code: "UPSTREAM_DOWN", message: "Unavailable." })
      .mockRejectedValueOnce({ code: "UPSTREAM_DOWN", message: "Unavailable." })
      .mockImplementation((params, store) => originalNavigate(params, store));
    const filterEffect = vi
      .spyOn(actionRegistry.filter_transactions, "effect")
      .mockRejectedValue({ code: "UPSTREAM_DOWN", message: "Unavailable." });
    const alternative = [
      { action: "navigate_to", params: { path: "/products" }, reason: "Continue safely." },
    ];
    const requestReplan = vi.fn(async () => replanResponse(alternative));
    const requestPlan = vi.fn(async () => planResponse(alternative));

    const result = await runWorkflow(
      [
        step("navigate_to", { path: "/transactions" }),
        step("filter_transactions", { status: "failed" }),
      ],
      {
        stepDelayMs: 0,
        store: appStore,
        onFailure: createRecoveryHandler({
          utterance: "Show failures",
          requestReplan,
          requestPlan,
        }),
      }
    );

    expect(requestReplan).toHaveBeenCalledOnce();
    expect(requestPlan).toHaveBeenCalledOnce();
    expect(filterEffect).toHaveBeenCalledTimes(2);
    expect(result.outcome).toBe("failed");
  });

  it("skips an optional action after its alternative cannot be replanned", async () => {
    vi.spyOn(actionRegistry.find_related_events, "effect").mockRejectedValue({
      code: "UPSTREAM_DOWN",
      message: "Unavailable.",
    });
    const emitter = new WorkflowEventEmitter();
    const decisions: string[] = [];
    emitter.on("recovery_decision", (event) => decisions.push(event.decision));
    const result = await runWorkflow(
      [step("find_related_events", { id: 1 })],
      {
        stepDelayMs: 0,
        eventEmitter: emitter,
        store: appStore,
        onFailure: createRecoveryHandler({
          utterance: "Find related events",
          requestReplan: async () => {
            throw new Error("No alternative available.");
          },
        }),
      }
    );

    expect(actionRegistry.find_related_events.optional).toBe(true);
    expect(result.steps[0].status).toBe("skipped");
    expect(decisions).toEqual(["retry", "replan", "skip"]);
  });

  it("pauses for an ambiguous answer and resumes with corrected parameters", async () => {
    const emitter = new WorkflowEventEmitter();
    emitter.on("clarification_needed", (event) => {
      expect(event.options).toEqual(["Provide a transaction ID", "Cancel recovery"]);
      event.resume("42");
    });
    const effect = vi
      .spyOn(actionRegistry.open_transaction, "effect")
      .mockRejectedValueOnce({
        code: "VALIDATION_ERROR",
        message: "Which failed payment? 3 matches.",
      })
      .mockImplementation(async () => {
        setDrawerOpenFor(42);
        return { ok: true, message: "Opened." };
      });

    const result = await runWorkflow(
      [step("open_transaction", {})],
      {
        stepDelayMs: 0,
        eventEmitter: emitter,
        store: appStore,
        onFailure: createRecoveryHandler({
          utterance: "Open a failed payment",
          paramsFromAnswer: (_context, answer) => ({ id: Number(answer) }),
        }),
      }
    );

    expect(effect).toHaveBeenCalledTimes(2);
    expect(effect.mock.calls[1][0]).toEqual({ id: 42 });
    expect(result.outcome).toBe("success");
    expect(appStore.getState().selectedTransactionId).toBe(42);
  });

  it("restores a drawer opened by a failed step before aborting", async () => {
    vi.spyOn(actionRegistry.open_transaction, "effect").mockImplementation(
      async () => {
        setDrawerOpenFor(1);
        throw new Error("Transaction details unavailable.");
      }
    );
    const result = await runWorkflow(
      [step("open_transaction", { id: 1 })],
      {
        stepDelayMs: 0,
        store: appStore,
        onFailure: createRecoveryHandler({
          utterance: "Open transaction 1",
          requestReplan: async () => {
            throw new Error("Replan unavailable.");
          },
        }),
      }
    );

    expect(result.outcome).toBe("failed");
    expect(appStore.getState().drawerOpen).toBe(false);
    expect(appStore.getState().selectedTransactionId).toBeNull();
  });

  it("treats an empty result as success and asks whether to widen the date range", async () => {
    const emitter = new WorkflowEventEmitter();
    const emptyMessages: string[] = [];
    const questions: string[] = [];
    emitter.on("step_empty", (event) => emptyMessages.push(event.message));
    emitter.on("clarification_needed", (event) => {
      questions.push(event.question);
      event.resume("Widen the date range");
    });
    vi.spyOn(actionRegistry.filter_transactions, "effect").mockImplementation(
      async () => {
        appStore.setState({
          filters: { ...DEFAULT_TRANSACTION_FILTERS, status: "failed" },
          transactions: [],
          transactionsLoading: false,
          transactionsError: null,
        });
        return {
          ok: true,
          kind: "empty",
          message: "No transactions matched these filters.",
        } satisfies ActionResult;
      }
    );
    const result = await runWorkflow(
      [step("filter_transactions", { status: "failed" })],
      { stepDelayMs: 0, eventEmitter: emitter, store: appStore }
    );

    expect(result.outcome).toBe("success");
    expect(result.steps[0].status).toBe("success");
    expect(emptyMessages).toEqual(["No transactions matched these filters."]);
    expect(questions[0]).toContain("widen the date range");
    expect(result.events.some((event) => event.type === "step_failed")).toBe(false);
  });

  it("runs retry, replan, and abort for forced API and verification failures", async () => {
    const emitter = new WorkflowEventEmitter();
    const decisions: string[] = [];
    emitter.on("recovery_decision", (event) => decisions.push(event.decision));
    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      {
        stepDelayMs: 0,
        store: appStore,
        eventEmitter: emitter,
        forceApiFailure: true,
        forceVerifyFailure: true,
        onFailure: createRecoveryHandler({
          utterance: "Open transactions",
          requestReplan: async () => {
            throw new Error("Alternative planning failed.");
          },
        }),
      }
    );

    expect(decisions).toEqual(["retry", "replan", "abort"]);
    expect(result.outcome).toBe("failed");
    expect(appStore.getState().currentRoute).toBe("/");
  });
});
