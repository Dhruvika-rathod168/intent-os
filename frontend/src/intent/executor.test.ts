import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type TransactionItem,
  type TransactionEventItem,
  type RootCauseResult,
} from "../api/client";
import { appStore, DEFAULT_TRANSACTION_FILTERS } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import {
  actionRegistry,
  type ActionResult,
} from "./registry";
import {
  runWorkflow,
  WorkflowEventEmitter,
  type WorkflowStep,
} from "./executor";

const transaction: TransactionItem = {
  id: 1,
  customer: "Example Customer",
  merchant: "Stripe",
  amount: 25,
  currency: "USD",
  status: "failed",
  failure_code: "GATEWAY_TIMEOUT",
  created_at: "2026-12-01T10:00:00Z",
  product_id: 1,
};

const transactionEvent: TransactionEventItem = {
  id: 1,
  transaction_id: 1,
  type: "payment_initiated",
  message: "Payment initiated.",
  timestamp: "2026-12-01T10:00:00Z",
};

const rootCause: RootCauseResult = {
  cause: "Gateway timed out.",
  evidence: ["Timeout"],
  suggested_resolution: "Retry safely.",
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function mockPaymentApi(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/transactions") return jsonResponse([transaction]);
      if (url.pathname === "/transactions/1") return jsonResponse(transaction);
      if (url.pathname === "/transactions/1/events") {
        return jsonResponse([transactionEvent]);
      }
      if (url.pathname === "/transactions/1/root-cause") {
        return jsonResponse(rootCause);
      }
      return new Response(
        JSON.stringify({ code: "NOT_FOUND", message: url.pathname }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    })
  );
}

function step(
  action: string,
  params: Record<string, unknown>,
  status: WorkflowStep["status"] = "allowed"
): WorkflowStep {
  return {
    stepId: `step-${action}`,
    action,
    params,
    status,
    reason: "Test workflow step.",
    requiredPermission: null,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
  vi.unstubAllGlobals();
});

describe("workflow executor", () => {
  it("runs three real registry actions and changes route, filters, and selection", async () => {
    mockPaymentApi();
    const result = await runWorkflow(
      [
        step("navigate_to", { path: "/transactions" }),
        step("filter_transactions", { status: "failed", merchant: "Stripe" }),
        step("open_transaction", { id: 1 }),
      ],
      { stepDelayMs: 0, store: appStore }
    );

    expect(result.outcome).toBe("success");
    expect(result.steps.map((item) => item.status)).toEqual([
      "success",
      "success",
      "success",
    ]);
    expect(appStore.getState().currentRoute).toBe("/transactions");
    expect(appStore.getState().filters.status).toBe("failed");
    expect(appStore.getState().selectedTransactionId).toBe(1);
  });

  it("skips denied and redundant steps", async () => {
    const emitter = new WorkflowEventEmitter();
    const skipped: string[] = [];
    emitter.on("step_skipped", (event) => skipped.push(event.stepId));
    const result = await runWorkflow(
      [
        step("navigate_to", { path: "/reports" }, "denied"),
        step("navigate_to", { path: "/" }, "skipped_redundant"),
      ],
      { stepDelayMs: 0, eventEmitter: emitter, store: appStore }
    );

    expect(result.outcome).toBe("partial");
    expect(result.steps.every((item) => item.status === "skipped")).toBe(true);
    expect(skipped).toEqual(["step-navigate_to", "step-navigate_to"]);
    expect(appStore.getState().currentRoute).toBe("/");
  });

  it("emits lifecycle events in order", async () => {
    const emitter = new WorkflowEventEmitter();
    const eventTypes: string[] = [];
    emitter.on("workflow_started", () => eventTypes.push("workflow_started"));
    emitter.on("step_started", () => eventTypes.push("step_started"));
    emitter.on("step_verifying", () => eventTypes.push("step_verifying"));
    emitter.on("step_succeeded", () => eventTypes.push("step_succeeded"));
    emitter.on("workflow_finished", () => eventTypes.push("workflow_finished"));

    await runWorkflow([step("navigate_to", { path: "/transactions" })], {
      stepDelayMs: 0,
      eventEmitter: emitter,
      store: appStore,
    });

    expect(eventTypes).toEqual([
      "workflow_started",
      "step_started",
      "step_verifying",
      "step_succeeded",
      "workflow_finished",
    ]);
  });

  it("reports verification failure even when the action effect succeeds", async () => {
    const emitter = new WorkflowEventEmitter();
    const failures: string[] = [];
    emitter.on("step_failed", (event) => failures.push(event.error.code));
    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      {
        stepDelayMs: 0,
        store: appStore,
        eventEmitter: emitter,
        forceVerifyFailure: true,
      }
    );

    expect(result.outcome).toBe("failed");
    expect(failures).toEqual(["FORCED_VERIFY_FAILURE"]);
    expect(appStore.getState().currentRoute).toBe("/transactions");
  });

  it("fails when an effect resolves without changing the app store", async () => {
    const effect = vi
      .spyOn(actionRegistry.navigate_to, "effect")
      .mockResolvedValue({ ok: true, message: "Reported success." });
    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      { stepDelayMs: 0, store: appStore }
    );

    expect(effect).toHaveBeenCalledOnce();
    expect(appStore.getState().currentRoute).toBe("/");
    expect(result.steps[0].status).toBe("failed");
    expect(result.steps[0].errors[0].code).toBe("VERIFICATION_FAILED");
  });

  it("retries a timed-out step once and then succeeds", async () => {
    const action = actionRegistry.navigate_to;
    const originalEffect = action.effect;
    const effect = vi
      .spyOn(action, "effect")
      .mockImplementationOnce(
        () => new Promise<ActionResult>(() => undefined)
      )
      .mockImplementation((params, store) => originalEffect(params, store));

    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      { stepDelayMs: 0, stepTimeoutMs: 10, store: appStore }
    );

    expect(effect).toHaveBeenCalledTimes(2);
    expect(result.outcome).toBe("success");
    expect(result.steps[0].errors[0].code).toBe("STEP_TIMEOUT");
    expect(appStore.getState().currentRoute).toBe("/transactions");
  });

  it("cancels after the current step and skips the remaining steps", async () => {
    const controller = new AbortController();
    const emitter = new WorkflowEventEmitter();
    const skipped: string[] = [];
    emitter.on("step_succeeded", () => controller.abort());
    emitter.on("step_skipped", (event) => skipped.push(event.stepId));

    const result = await runWorkflow(
      [
        step("navigate_to", { path: "/transactions" }),
        step("filter_transactions", { status: "failed" }),
        step("open_transaction", { id: 1 }),
      ],
      {
        signal: controller.signal,
        stepDelayMs: 0,
        eventEmitter: emitter,
        store: appStore,
      }
    );

    expect(result.outcome).toBe("cancelled");
    expect(skipped).toEqual(["step-filter_transactions", "step-open_transaction"]);
  });

  it("pauses for clarification and resumes with the supplied answer", async () => {
    const emitter = new WorkflowEventEmitter();
    emitter.on("clarification_needed", (event) => {
      expect(event.question).toBe("Which transaction?");
      expect(event.options).toEqual(["TXN-1"]);
      event.resume("TXN-1");
    });

    const result = await runWorkflow(
      [
        step("ask_clarification", {
          question: "Which transaction?",
          options: ["TXN-1"],
        }),
      ],
      { stepDelayMs: 0, eventEmitter: emitter, store: appStore }
    );

    expect(result.outcome).toBe("success");
    expect(result.clarificationAnswers["step-ask_clarification"]).toBe("TXN-1");
    expect(appStore.getState().clarification).toBeNull();
  });

  it("supports forcing the next action effect to fail", async () => {
    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      { stepDelayMs: 0, store: appStore, forceApiFailure: true }
    );

    expect(result.outcome).toBe("failed");
    expect(result.steps[0].errors[0]).toEqual({
      code: "FORCED_API_FAILURE",
      message: "Forced API failure for demonstration.",
    });
    expect(appStore.getState().currentRoute).toBe("/");
  });

  it("awaits the failure hook before skipping a failed step", async () => {
    let failedAction = "";
    const result = await runWorkflow(
      [
        step("navigate_to", { path: "/transactions" }),
        step("navigate_to", { path: "/products" }),
      ],
      {
        stepDelayMs: 0,
        store: appStore,
        forceApiFailure: true,
        onFailure: ({ step: failedStep, error }) => {
          failedAction = failedStep.action;
          expect(error.code).toBe("FORCED_API_FAILURE");
          return "skip";
        },
      }
    );

    expect(failedAction).toBe("navigate_to");
    expect(result.outcome).toBe("partial");
    expect(result.steps.map((item) => item.status)).toEqual(["skipped", "success"]);
    expect(appStore.getState().currentRoute).toBe("/products");
  });

  it("uses the API error body code and message", async () => {
    const action = actionRegistry.navigate_to;
    vi.spyOn(action, "effect").mockRejectedValue({
      code: "UPSTREAM_DOWN",
      message: "Payment API is unavailable.",
    });
    const result = await runWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      { stepDelayMs: 0, store: appStore }
    );

    expect(result.steps[0].errors[0]).toEqual({
      code: "UPSTREAM_DOWN",
      message: "Payment API is unavailable.",
    });
  });
});
