// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserRouter } from "react-router-dom";
import type {
  IntentParseResponse,
  IntentPlanResponse,
  IntentStep,
  TransactionItem,
} from "../api/client";
import { appStore, DEFAULT_TRANSACTION_FILTERS } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import IntentCommandBar from "./IntentCommandBar";
import barSource from "./IntentCommandBar.tsx?raw";

const transaction: TransactionItem = {
  id: 17,
  customer: "Northstar Logistics",
  merchant: "Stripe",
  amount: 2499,
  currency: "USD",
  status: "failed",
  failure_code: "GATEWAY_TIMEOUT",
  created_at: "2026-12-02T10:00:00Z",
  product_id: 1,
};

const events = [
  {
    id: 1,
    transaction_id: transaction.id,
    type: "payment_initiated",
    message: "Payment initiated.",
    timestamp: transaction.created_at,
  },
];

const rootCause = {
  cause: "Gateway timed out.",
  evidence: ["The gateway did not respond."],
  suggested_resolution: "Retry with the failover gateway.",
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function makeParsed(
  steps: IntentStep[],
  overrides: Partial<IntentParseResponse> = {}
): IntentParseResponse {
  return {
    intent: "Test goal",
    confidence: 0.9,
    source: "llm",
    steps,
    needs_clarification: false,
    clarification_question: null,
    missing_params: [],
    ...overrides,
  };
}

function makePlan(
  steps: IntentStep[],
  options: {
    deniedIndex?: number;
    blocked?: boolean;
    prefixLength?: number;
  } = {}
): IntentPlanResponse {
  const workflow = steps.map((step, index) => ({
    ...step,
    stepId: `step-${index + 1}`,
    status: index === options.deniedIndex ? ("denied" as const) : ("allowed" as const),
    requiredPermission:
      index === options.deniedIndex ? "refund_transaction" : null,
    allowedRoles: index === options.deniedIndex ? ["admin"] : null,
  }));
  return {
    workflow,
    blocked: options.blocked ?? options.deniedIndex !== undefined,
    partial_executable_prefix: workflow
      .slice(0, options.prefixLength ?? workflow.length)
      .filter((step) => step.status !== "denied")
      .map((step) => step.stepId),
    summary: `${workflow.length} step(s) ready.`,
    needs_clarification: false,
    missing_params: [],
    clarification_question: null,
  };
}

let parseResponses: IntentParseResponse[];
let planResponse: IntentPlanResponse;
let fetchCalls: string[];
let planBodies: Array<{ steps: IntentStep[] }> = [];
let delayedTransactions: Promise<Response> | null;
let resolveDelayedTransactions: ((response: Response) => void) | null;

function installFetch(): void {
  fetchCalls = [];
  planBodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      fetchCalls.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);
      if (url.pathname === "/intent/parse") {
        return jsonResponse(parseResponses.shift() ?? makeParsed([]));
      }
      if (url.pathname === "/intent/plan") {
        planBodies.push(JSON.parse(String(init?.body)) as { steps: IntentStep[] });
        return jsonResponse(planResponse);
      }
      if (url.pathname === "/audit") return jsonResponse({ created: 1 });
      if (url.pathname === "/transactions" && delayedTransactions) {
        return delayedTransactions;
      }
      if (url.pathname === "/transactions") return jsonResponse([transaction]);
      if (url.pathname === `/transactions/${transaction.id}`) {
        return jsonResponse(transaction);
      }
      if (url.pathname === `/transactions/${transaction.id}/events`) {
        return jsonResponse(events);
      }
      if (url.pathname === `/transactions/${transaction.id}/root-cause`) {
        return jsonResponse(rootCause);
      }
      return new Response(
        JSON.stringify({ code: "NOT_FOUND", message: url.pathname }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    })
  );
}

function renderBar() {
  return render(
    <BrowserRouter>
      <IntentCommandBar />
    </BrowserRouter>
  );
}

function openBar(): void {
  act(() => appStore.getState().openIntentBar());
}

function enterIntent(utterance = "Open transactions"): void {
  fireEvent.change(screen.getByTestId("intent-input"), {
    target: { value: utterance },
  });
  fireEvent.submit(screen.getByLabelText("Intent command"));
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  parseResponses = [
    makeParsed([{ action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." }]),
  ];
  planResponse = makePlan([
    { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
  ]);
  delayedTransactions = null;
  resolveDelayedTransactions = null;
  installFetch();
  appStore.setState({
    currentRoute: "/",
    dashboardTransactions: [transaction],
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
    currentWorkflowId: null,
    recoveryMessage: null,
    intentError: null,
    editingWorkflow: false,
  });
  useAuthStore.setState({
    token: "intent-test-token",
    user: {
      id: 4,
      name: "Test Analyst",
      email: "analyst@example.com",
      role: "analyst",
      permissions: ["view_transactions", "filter_advanced", "view_failure_details"],
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("global intent command bar", () => {
  it("opens with Ctrl+K, focuses the input, traps keyboard focus, and closes with Escape", async () => {
    renderBar();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const input = await screen.findByTestId("intent-input");
    expect(document.activeElement).toBe(input);
    const chips = screen.getAllByTestId("intent-chip");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(document.activeElement).toBe(chips[0]);
    fireEvent.keyDown(chips[chips.length - 1], { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByLabelText("Close intent bar"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByTestId("intent-bar")).toBeNull();
  });

  it("shows understanding while parsing, then renders the planned timeline and source badge", async () => {
    let resolveParse: ((response: Response) => void) | null = null;
    const pendingParse = new Promise<Response>((resolve) => {
      resolveParse = resolve;
    });
    vi.mocked(fetch).mockImplementationOnce(async () => pendingParse);
    renderBar();
    openBar();
    enterIntent();
    expect((await screen.findByTestId("intent-understanding")).textContent).toContain(
      "Understanding intent..."
    );

    await act(async () => {
      resolveParse?.(jsonResponse(parseResponses.shift()));
    });
    await screen.findByTestId("workflow-timeline");
    expect(screen.getByTestId("plan-source").textContent).toContain("AI");
  });

  it("shows denied permission details and runs only the safe executable prefix", async () => {
    const steps = [
      { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
      { action: "refund_transaction", params: { id: transaction.id }, reason: "Refund the payment." },
    ];
    parseResponses = [makeParsed(steps)];
    planResponse = makePlan(steps, { deniedIndex: 1, prefixLength: 1 });
    renderBar();
    openBar();
    enterIntent("Open and refund this payment");

    await screen.findByText(/Requires refund_transaction; allowed roles: admin/);
    expect(screen.getByTestId("run-safe-button")).not.toBeNull();
    fireEvent.click(screen.getByTestId("run-safe-button"));
    expect((await screen.findByTestId("outcome-summary")).textContent).toContain("partial");
    expect(appStore.getState().currentRoute).toBe("/transactions");
    expect(screen.getByTestId("step-status-step-2").textContent).toContain("denied");
  });

  it("waits for Run when auto-run is off and executes actions that change real app state", async () => {
    const steps = [
      { action: "navigate_to", params: { path: "/transactions" }, reason: "Open transactions." },
      { action: "filter_transactions", params: { status: "failed" }, reason: "Show failures." },
      { action: "open_transaction", params: { id: transaction.id }, reason: "Inspect this payment." },
    ];
    parseResponses = [makeParsed(steps)];
    planResponse = makePlan(steps);
    renderBar();
    openBar();
    enterIntent("Find why payment 17 failed");

    await screen.findByTestId("workflow-timeline");
    expect(appStore.getState().currentRoute).toBe("/");
    fireEvent.click(screen.getByTestId("run-button"));
    expect((await screen.findByTestId("outcome-summary")).textContent).toContain("success");
    expect(appStore.getState().currentRoute).toBe("/transactions");
    expect(appStore.getState().filters.status).toBe("failed");
    expect(appStore.getState().drawerOpen).toBe(true);
    expect(appStore.getState().selectedTransactionId).toBe(transaction.id);

    const workflowId = appStore.getState().currentWorkflowId;
    const auditLink = screen.getByTestId("audit-link");
    expect(auditLink.getAttribute("href")).toBe(
      `/history?workflow_id=${encodeURIComponent(workflowId ?? "")}`
    );
    expect(fetchCalls).toContain("POST /audit");
  });

  it("runs immediately when auto-run is enabled and no planned step is denied", async () => {
    parseResponses = [
      makeParsed([
        { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
      ]),
    ];
    act(() => appStore.getState().setAutoRun(true));
    renderBar();
    openBar();
    enterIntent();

    expect((await screen.findByTestId("outcome-summary")).textContent).toContain("success");
    expect(appStore.getState().currentRoute).toBe("/transactions");
  });

  it("edits simple parameters, removes optional steps, and re-plans", async () => {
    const steps = [
      { action: "open_transaction", params: { id: transaction.id }, reason: "Inspect payment." },
      { action: "find_related_events", params: { id: transaction.id }, reason: "Load related events." },
    ];
    parseResponses = [makeParsed(steps)];
    planResponse = makePlan(steps);
    renderBar();
    openBar();
    enterIntent("Inspect payment 17");
    await screen.findByTestId("workflow-timeline");

    fireEvent.click(screen.getByTestId("edit-button"));
    fireEvent.change(screen.getByLabelText("id for open transaction"), {
      target: { value: "23" },
    });
    fireEvent.click(screen.getByTestId("remove-step-step-2"));
    planResponse = makePlan([
      { action: "open_transaction", params: { id: 23 }, reason: "Inspect payment." },
    ]);
    fireEvent.click(screen.getByTestId("replan-button"));

    await waitFor(() => {
      expect(appStore.getState().workflow).toHaveLength(1);
      expect(appStore.getState().workflow[0].params.id).toBe(23);
    });
    expect(planBodies[1].steps).toEqual([
      { action: "open_transaction", params: { id: 23 }, reason: "Inspect payment." },
    ]);
  });

  it("writes a cancelled pre-run workflow to the audit trail", async () => {
    parseResponses = [
      makeParsed([
        { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
      ]),
    ];
    renderBar();
    openBar();
    enterIntent();
    await screen.findByTestId("workflow-timeline");
    fireEvent.click(screen.getByTestId("cancel-button"));

    expect((await screen.findByTestId("outcome-summary")).textContent).toContain(
      "cancelled"
    );
    await waitFor(() => expect(fetchCalls).toContain("POST /audit"));
  });

  it("re-parses after a pre-plan clarification and resumes a paused workflow", async () => {
    const readySteps = [
      { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
    ];
    parseResponses = [
      makeParsed([], {
        needs_clarification: true,
        clarification_question: "Which payment should I inspect?",
        missing_params: ["transaction_id"],
      }),
      makeParsed(readySteps),
    ];
    planResponse = makePlan(readySteps);
    renderBar();
    openBar();
    enterIntent("Find why a payment failed");
    expect((await screen.findByTestId("clarification-card")).textContent).toContain(
      "Which payment should I inspect?"
    );
    fireEvent.click(screen.getAllByTestId("clarification-option")[0]);
    await screen.findByTestId("workflow-timeline");
    expect(fetchCalls.filter((call) => call === "POST /intent/parse")).toHaveLength(2);
  });

  it("pauses on a mid-workflow clarification and continues from the user's answer", async () => {
    const steps = [
      {
        action: "ask_clarification",
        params: { question: "Which area should I inspect?", options: ["Payments", "Products"] },
        reason: "Clarify the requested problem area.",
      },
    ];
    parseResponses = [
      makeParsed(steps),
      makeParsed([
        { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
      ]),
    ];
    planResponse = makePlan(steps);
    renderBar();
    openBar();
    enterIntent("Show me problems");
    await screen.findByTestId("workflow-timeline");
    fireEvent.click(screen.getByTestId("run-button"));
    expect((await screen.findByTestId("clarification-card")).textContent).toContain(
      "Which area should I inspect?"
    );
    fireEvent.change(screen.getByLabelText("Your answer"), {
      target: { value: "Payments" },
    });
    fireEvent.submit(screen.getByLabelText("Answer clarification"));
    await waitFor(() => {
      expect(fetchCalls.filter((call) => call === "POST /intent/parse")).toHaveLength(2);
      expect(appStore.getState().phase).toBe("planned");
    });
  });

  it("aborts a running workflow and marks remaining steps skipped", async () => {
    const steps = [
      { action: "navigate_to", params: { path: "/transactions" }, reason: "Open payments." },
      { action: "filter_transactions", params: { status: "failed" }, reason: "Show failures." },
      { action: "open_transaction", params: { id: transaction.id }, reason: "Inspect payment." },
    ];
    parseResponses = [makeParsed(steps)];
    planResponse = makePlan(steps);
    delayedTransactions = new Promise<Response>((resolve) => {
      resolveDelayedTransactions = resolve;
    });
    renderBar();
    openBar();
    enterIntent();
    await screen.findByTestId("workflow-timeline");
    fireEvent.click(screen.getByTestId("run-button"));
    await waitFor(() =>
      expect(screen.getByTestId("step-status-step-2").textContent).toContain("running")
    );
    fireEvent.click(screen.getByTestId("cancel-button"));
    expect((await screen.findByTestId("outcome-summary")).textContent).toContain("cancelled");
    expect(screen.getByTestId("step-status-step-2").textContent).toContain("skipped");
    expect(screen.getByTestId("step-status-step-3").textContent).toContain("skipped");

    await act(async () => {
      resolveDelayedTransactions?.(jsonResponse([transaction]));
    });
  });

  it("keeps intent state in appStore rather than component useState", () => {
    expect(barSource).not.toMatch(/\buseState\b/);
  });

  it("redirects expired sessions to login", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () =>
      new Response(
        JSON.stringify({ code: "UNAUTHORIZED", message: "Session expired." }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    );
    renderBar();
    openBar();
    enterIntent();

    await waitFor(() => {
      expect(appStore.getState().currentRoute).toBe("/login");
      expect(appStore.getState().intentBarOpen).toBe(false);
    });
    expect(useAuthStore.getState().token).toBeNull();
  });
});
