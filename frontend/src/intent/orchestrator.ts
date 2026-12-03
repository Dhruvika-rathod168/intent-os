import {
  ApiClientError,
  parseIntentRequest,
  planIntentRequest,
  replanIntentRequest,
  type IntentAppState,
  type IntentPlanResponse,
  type IntentStep,
  type UserRole,
} from "../api/client";
import {
  appStore,
  type IntentOutcome,
  type IntentStepStatus,
} from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import {
  runWorkflow,
  WorkflowEventEmitter,
  type WorkflowStep,
} from "./executor";
import { createAuditLogger } from "./auditLogger";
import { createRecoveryHandler } from "./recovery";

let activeController: AbortController | null = null;
let clarificationResume: ((answer: string) => void) | null = null;
let clarificationReparse = false;
let reparseAfterWorkflow = false;
let emptyResultSeen = false;

function createWorkflowId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function currentAppState(): IntentAppState {
  const state = appStore.getState();
  return {
    route: state.currentRoute,
    filters: { ...state.filters },
    selectedTransactionId: state.selectedTransactionId,
    selectedProductIds: [...state.selectedProductIds],
    activeReportId: state.activeReportId,
    selectedTransactionStatus: state.selectedTransaction?.status ?? null,
  };
}

function redirectToLogin(): void {
  useAuthStore.getState().logout();
  appStore.getState().setIntentError("Your session expired. Please sign in again.");
  appStore.getState().setIntentPhase("error");
  appStore.getState().closeIntentBar();
  appStore.getState().navigate("/login");
}

function handleRequestError(error: unknown): void {
  if (error instanceof ApiClientError && error.status === 401) {
    redirectToLogin();
    return;
  }
  appStore.getState().setIntentError(
    error instanceof Error ? error.message : "The intent request failed."
  );
  appStore.getState().setIntentPhase("error");
}

function getCredentials(): { token: string; role: UserRole } | null {
  const auth = useAuthStore.getState();
  if (!auth.token || !auth.user) {
    appStore.getState().navigate("/login");
    appStore.getState().setIntentError("Sign in to run an intent.");
    appStore.getState().setIntentPhase("error");
    return null;
  }
  return { token: auth.token, role: auth.user.role };
}

function withUnauthorizedRedirect<T>(request: () => Promise<T>): Promise<T> {
  return request().catch((error: unknown) => {
    if (error instanceof ApiClientError && error.status === 401) {
      redirectToLogin();
    }
    throw error;
  });
}

function toWorkflowStep(
  step: IntentPlanResponse["workflow"][number]
): WorkflowStep {
  return {
    stepId: step.stepId,
    action: step.action,
    params: step.params,
    status: step.status,
    reason: step.reason,
    requiredPermission: step.requiredPermission,
    allowedRoles: step.allowedRoles,
  };
}

function initialStepStatus(step: WorkflowStep): IntentStepStatus {
  if (step.status === "denied") return "denied";
  if (step.status === "skipped_redundant") return "already_satisfied";
  return "pending";
}

function statusesFor(workflow: WorkflowStep[]): Record<string, IntentStepStatus> {
  return Object.fromEntries(
    workflow.map((step) => [step.stepId, initialStepStatus(step)])
  );
}

function clarificationOptions(options: string[], missing: string[] = []): string[] {
  const candidates = options.length > 0
    ? options
    : missing.map((item) => `Provide ${item.replace(/_/g, " ")}`);
  const normalized = [...new Set(candidates)].slice(0, 4);
  while (normalized.length < 2) {
    normalized.push(normalized.length === 0 ? "Add more detail" : "Explain another way");
  }
  return normalized;
}

function setClarification(question: string, options: string[]): void {
  const store = appStore.getState();
  store.setClarification({
    question,
    options: clarificationOptions(options),
  });
  store.setIntentPhase("clarifying");
}

function toIntentOutcome(
  result: Awaited<ReturnType<typeof runWorkflow>>,
  workflow: WorkflowStep[],
  stepStatuses: Record<string, IntentStepStatus>,
  emptyResult: boolean
): IntentOutcome {
  const completed = result.steps
    .filter((step) => step.status === "success")
    .map((step) => step.action.replace(/_/g, " "));
  const skippedReasons = new Map(
    result.steps
      .filter((step) => step.status === "skipped")
      .map((step) => [step.stepId, step.reason])
  );
  const skipped = workflow
    .filter(
      (step) =>
        stepStatuses[step.stepId] === "skipped" && step.status !== "denied"
    )
    .map((step) =>
      `${step.action.replace(/_/g, " ")}: ${skippedReasons.get(step.stepId) ||
        "Not included in the executable safe prefix."}`
    );
  const denied = workflow
    .filter((step) => step.status === "denied")
    .map((step) => {
      const roles = step.allowedRoles?.length
        ? `; allowed roles: ${step.allowedRoles.join(", ")}`
        : "";
      const permission = step.requiredPermission
        ? `requires ${step.requiredPermission}`
        : "permission denied";
      return `${step.action.replace(/_/g, " ")}: ${permission}${roles}`;
    });

  const hasPartialWork = skipped.length > 0 || denied.length > 0;
  const failureDetails = result.steps
    .filter((step) => step.status === "failed")
    .map((step) => `${step.action.replace(/_/g, " ")}: ${step.errors[0]?.message ?? "Action failed."}`);
  const status: IntentOutcome["status"] = emptyResult && result.outcome === "success"
    ? "empty-result"
    : result.outcome === "success" && hasPartialWork
      ? "partial"
      : result.outcome;
  const summary =
    status === "success"
      ? `Completed ${completed.length} step(s): ${completed.join(", ") || "no actions were needed"}.`
      : status === "empty-result"
        ? "The workflow completed, but no matching results were found."
        : status === "partial"
          ? `Completed ${completed.length} step(s); some work was skipped or denied.`
          : status === "cancelled"
            ? "Workflow cancelled; remaining steps were skipped."
              : `Workflow failed before all requested actions could complete.${
                  failureDetails.length > 0 ? ` ${failureDetails.join("; ")}` : ""
                }`;

  return { status, summary, completed, skipped, denied };
}

function installWorkflowListeners(
  emitter: WorkflowEventEmitter,
  controller: AbortController
): () => void {
  const unsubscribers = [
    emitter.on("workflow_started", () => {
      appStore.getState().setIntentPhase("running");
    }),
    emitter.on("planner_steps", (event) => {
      const current = appStore.getState().workflow;
      const addedSteps = event.workflow.filter(
        (step) => !current.some((existing) => existing.stepId === step.stepId)
      );
      if (addedSteps.length > 0) {
        appStore.getState().setWorkflow([...current, ...addedSteps]);
      }
      appStore.getState().setStepStatuses({
        ...appStore.getState().stepStatuses,
        ...statusesFor(event.workflow),
      });
    }),
    emitter.on("step_started", (event) => {
      appStore.getState().setStepStatus(event.stepId, "running");
    }),
    emitter.on("step_verifying", (event) => {
      appStore.getState().setStepStatus(event.stepId, "verifying");
    }),
    emitter.on("step_succeeded", (event) => {
      appStore.getState().setStepStatus(event.stepId, "success");
    }),
    emitter.on("step_failed", (event) => {
      appStore.getState().setStepStatus(event.stepId, "failed");
    }),
    emitter.on("step_skipped", (event) => {
      appStore.getState().setStepStatus(event.stepId, "skipped");
    }),
    emitter.on("step_empty", () => {
      emptyResultSeen = true;
    }),
    emitter.on("recovery_decision", (event) => {
      const label: Record<typeof event.decision, string> = {
        retry: "Retrying",
        replan: "Re-planning",
        skip: "Skipping",
        ask: "Clarification needed",
        abort: "Stopping",
      };
      appStore.getState().setRecoveryMessage({
        stepId: event.stepId,
        decision: label[event.decision],
        reason: event.reason,
      });
    }),
    emitter.on("clarification_needed", (event) => {
      const action = appStore
        .getState()
        .workflow.find((step) => step.stepId === event.stepId)?.action;
      clarificationReparse =
        action === "ask_clarification" || emptyResultSeen;
      clarificationResume = event.resume;
      setClarification(event.question, event.options);
    }),
    emitter.on("audit_upload_failed", (event) => {
      if (/\b401\b|unauthorized/i.test(event.message)) {
        redirectToLogin();
      }
      appStore.getState().setRecoveryMessage({
        stepId: "",
        decision: "Audit log pending",
        reason: `${event.message} ${event.queuedRows} row(s) remain queued.`,
      });
    }),
  ];

  if (controller.signal.aborted) {
    appStore.getState().setIntentPhase("finished");
  }
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

async function requestPlan(
  steps: IntentStep[],
  token: string,
  role: UserRole
): Promise<IntentPlanResponse> {
  return planIntentRequest(token, {
    steps,
    currentAppState: currentAppState(),
    userRole: role,
  });
}

async function acceptPlan(
  response: IntentPlanResponse,
  autoRunAfterPlan: boolean
): Promise<void> {
  const workflow = response.workflow.map(toWorkflowStep);
  const store = appStore.getState();
  store.setWorkflow(workflow);
  store.setPartialExecutablePrefix(response.partial_executable_prefix);
  store.setPlanBlocked(response.blocked);
  store.setStepStatuses(statusesFor(workflow));
  store.setCurrentWorkflowId(createWorkflowId());
  store.setRecoveryMessage(null);

  if (response.needs_clarification || workflow.length === 0) {
    setClarification(
      response.clarification_question ??
        response.summary ??
        "Please provide more detail to plan this request.",
      clarificationOptions([], response.missing_params)
    );
    return;
  }

  store.setIntentPhase("planned");
  if (autoRunAfterPlan && !workflow.some((step) => step.status === "denied")) {
    await executeWorkflow(false);
  }
}

export async function submitIntent(utterance: string): Promise<void> {
  const trimmed = utterance.trim();
  if (!trimmed) return;
  if (activeController && !activeController.signal.aborted) return;

  const store = appStore.getState();
  const credentials = getCredentials();
  if (!credentials) return;

  store.setUtterance(trimmed);
  store.setIntentError(null);
  store.setIntentOutcome(null);
  store.setParsedPlan(null);
  store.setWorkflow([]);
  store.setPartialExecutablePrefix([]);
  store.setPlanBlocked(false);
  store.setStepStatuses({});
  store.setCurrentWorkflowId(null);
  store.setRecoveryMessage(null);
  store.clearClarification();
  store.setEditingWorkflow(false);
  store.setIntentPhase("understanding");

  try {
    const parsed = await parseIntentRequest(credentials.token, {
      utterance: trimmed,
      currentAppState: currentAppState(),
      userRole: credentials.role,
      force_fallback: store.forceFallbackParser,
    });
    appStore.getState().setParsedPlan(parsed);
    if (parsed.needs_clarification) {
      setClarification(
        parsed.clarification_question ?? "Could you clarify what you want to do?",
        clarificationOptions([], parsed.missing_params)
      );
      return;
    }

    const plan = await requestPlan(
      parsed.steps,
      credentials.token,
      credentials.role
    );
    await acceptPlan(
      plan,
      appStore.getState().autoRun
    );
  } catch (error) {
    handleRequestError(error);
  }
}

export async function replanEditedWorkflow(): Promise<void> {
  const store = appStore.getState();
  const credentials = getCredentials();
  if (!credentials) return;
  store.setIntentPhase("understanding");
  store.setIntentError(null);
  try {
    const steps = store.workflow.map(({ action, params, reason }) => ({
      action,
      params,
      reason,
    }));
    const response = await requestPlan(
      steps,
      credentials.token,
      credentials.role
    );
    await acceptPlan(
      response,
      false
    );
    appStore.getState().setEditingWorkflow(false);
  } catch (error) {
    handleRequestError(error);
  }
}

export async function answerClarification(answer: string): Promise<void> {
  const trimmed = answer.trim();
  if (!trimmed) return;
  if (/^(cancel workflow|cancel recovery)$/i.test(trimmed)) {
    cancelWorkflow();
    return;
  }

  const store = appStore.getState();
  store.clearClarification();
  if (clarificationResume) {
    const resume = clarificationResume;
    const shouldReparse = clarificationReparse;
    clarificationResume = null;
    clarificationReparse = false;
    if (shouldReparse) {
      store.setUtterance(`${store.utterance}\n${trimmed}`);
      reparseAfterWorkflow = true;
    }
    store.setIntentPhase("running");
    resume(trimmed);
    return;
  }

  await submitIntent(`${store.utterance}\n${trimmed}`);
}

export async function executeWorkflow(safeOnly = false): Promise<void> {
  if (activeController && !activeController.signal.aborted) return;
  const store = appStore.getState();
  const credentials = getCredentials();
  if (!credentials) return;
  const workflow = store.workflow;
  const workflowId = store.currentWorkflowId ?? createWorkflowId();
  store.setCurrentWorkflowId(workflowId);
  emptyResultSeen = false;
  clarificationResume = null;
  clarificationReparse = false;

  const executableIds = new Set(
    safeOnly
      ? store.partialExecutablePrefix
      : workflow.map((step) => step.stepId)
  );
  const selectedWorkflow = workflow.filter((step) => executableIds.has(step.stepId));
  const nextStatuses = statusesFor(workflow);
  if (safeOnly) {
    for (const step of workflow) {
      if (!executableIds.has(step.stepId) && step.status !== "denied") {
        nextStatuses[step.stepId] = "skipped";
      }
    }
  }
  store.setStepStatuses(nextStatuses);

  store.setIntentPhase("running");
  store.setIntentError(null);
  store.setIntentOutcome(null);
  store.setRecoveryMessage(null);
  const controller = new AbortController();
  activeController = controller;
  const emitter = new WorkflowEventEmitter();
  const unsubscribeUi = installWorkflowListeners(emitter, controller);
  const audit = createAuditLogger(emitter, {
    utterance: store.utterance,
    workflow,
    workflowId,
  });
  const recovery = createRecoveryHandler({
    utterance: store.utterance,
    requestReplan: (payload) =>
      withUnauthorizedRedirect(() =>
        replanIntentRequest(credentials.token, payload)
      ),
    requestPlan: ({ steps, currentAppState: appState, userRole }) =>
      withUnauthorizedRedirect(() =>
        planIntentRequest(credentials.token, {
          steps,
          currentAppState: appState,
          userRole,
        })
      ),
  });

  let shouldReparse = false;
  try {
    const result = await runWorkflow(selectedWorkflow, {
      store: appStore,
      eventEmitter: emitter,
      signal: controller.signal,
      onFailure: recovery,
      stepDelayMs:
        import.meta.env.MODE === "test"
          ? 0
          : appStore.getState().demoStepDelayMs,
      forceApiFailure: appStore.getState().demoForceApiFailure,
      forceVerifyFailure: appStore.getState().demoForceVerifyFailure,
    });
    await audit.flush();
    if (!useAuthStore.getState().token) return;
    const finalWorkflow = appStore.getState().workflow;
    const outcome = toIntentOutcome(
      result,
      finalWorkflow,
      appStore.getState().stepStatuses,
      emptyResultSeen
    );
    appStore.getState().setIntentOutcome(outcome);
    appStore.getState().setIntentPhase("finished");

    if (reparseAfterWorkflow && result.clarificationAnswers) {
      const answers = Object.values(result.clarificationAnswers);
      const answer = answers[answers.length - 1];
      clarificationReparse = false;
      reparseAfterWorkflow = false;
      if (answer) {
        shouldReparse = true;
      }
    }
  } catch (error) {
    handleRequestError(error);
  } finally {
    audit.unsubscribe();
    unsubscribeUi();
    activeController = null;
    appStore.getState().clearClarification();
  }
  if (shouldReparse) {
    await submitIntent(appStore.getState().utterance);
  }
}

export function cancelWorkflow(): void {
  if (activeController && !activeController.signal.aborted) {
    activeController.abort();
    return;
  }
  const store = appStore.getState();
  const denied = store.workflow.filter((step) => step.status === "denied");
  store.setStepStatuses({
    ...store.stepStatuses,
    ...Object.fromEntries(
      store.workflow
        .filter((step) => step.status !== "denied")
        .map((step) => [step.stepId, "skipped" as const])
    ),
  });
  store.setIntentOutcome({
    status: "cancelled",
    summary: "Workflow cancelled before execution.",
    completed: [],
    skipped: store.workflow
      .filter((step) => step.status !== "denied")
      .map((step) => `${step.action.replace(/_/g, " ")}: Cancelled before execution.`),
    denied: denied.map((step) => {
      const permission = step.requiredPermission ?? "additional permission";
      const roles = step.allowedRoles?.length
        ? `; allowed roles: ${step.allowedRoles.join(", ")}`
        : "";
      return `${step.action.replace(/_/g, " ")}: requires ${permission}${roles}`;
    }),
  });
  store.clearClarification();
  store.setIntentPhase("finished");

  if (store.workflow.length > 0 && store.currentWorkflowId) {
    const emitter = new WorkflowEventEmitter();
    const audit = createAuditLogger(emitter, {
      utterance: store.utterance,
      workflow: store.workflow,
      workflowId: store.currentWorkflowId,
    });
    const controller = new AbortController();
    controller.abort();
    const unsubscribe = emitter.on("audit_upload_failed", (event) => {
      if (/\b401\b|unauthorized/i.test(event.message)) redirectToLogin();
    });
    void runWorkflow(store.workflow, {
      store: appStore,
      eventEmitter: emitter,
      signal: controller.signal,
      stepDelayMs: 0,
    })
      .then(() => audit.flush())
      .catch((error: unknown) => {
        appStore.getState().setIntentError(
          error instanceof Error ? error.message : "Unable to audit the cancelled workflow."
        );
        appStore.getState().setIntentPhase("error");
      })
      .finally(() => {
        audit.unsubscribe();
        unsubscribe();
      });
  }
}

export function closeIntentBar(): void {
  appStore.getState().closeIntentBar();
}

export function openIntentBar(): void {
  appStore.getState().openIntentBar();
}
