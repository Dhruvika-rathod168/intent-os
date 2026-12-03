import { appStore } from "../store/useAppStore";
import {
  getAction,
  type ActionResult,
  type ActionStore,
} from "./registry";
import { verifyStep } from "./verifier";

export type PlannedStepStatus =
  | "allowed"
  | "denied"
  | "auto_added"
  | "skipped_redundant";

export interface WorkflowStep {
  stepId: string;
  action: string;
  params: Record<string, unknown>;
  status: PlannedStepStatus;
  reason: string;
  requiredPermission: string | null;
  allowedRoles?: string[] | null;
}

export interface WorkflowErrorDetails {
  code: string;
  message: string;
}

export interface StepExecutionResult {
  stepId: string;
  action: string;
  status: "success" | "failed" | "skipped";
  durationMs: number;
  errors: WorkflowErrorDetails[];
  reason?: string;
}

export type WorkflowOutcome = "success" | "partial" | "failed" | "cancelled";

export type FailureDecision =
  | "retry"
  | "skip"
  | "abort"
  | "resume_with_params"
  | { type: "resume_with_params"; params: Record<string, unknown> }
  | { type: "replan"; steps: WorkflowStep[] };

export interface StepFailureContext {
  step: WorkflowStep;
  params: Record<string, unknown>;
  error: WorkflowErrorDetails;
  attempt: number;
  store: ActionStore;
  previousState: ReturnType<ActionStore["getState"]>;
  completedSteps: WorkflowStep[];
  eventEmitter: WorkflowEventEmitter;
  emitRecoveryDecision: (
    decision: "retry" | "replan" | "skip" | "ask" | "abort",
    reason: string
  ) => void;
  emitPlannedSteps: (workflow: WorkflowStep[]) => void;
  requestClarification: (
    question: string,
    options: string[]
  ) => Promise<string | null>;
}

export type WorkflowEventMap = {
  workflow_started: { totalSteps: number };
  planner_steps: { workflow: WorkflowStep[] };
  step_started: { stepId: string; action: string; attempt: number };
  step_verifying: { stepId: string; action: string; attempt: number };
  step_succeeded: {
    stepId: string;
    action: string;
    attempt: number;
    durationMs: number;
  };
  step_failed: {
    stepId: string;
    action: string;
    attempt: number;
    error: WorkflowErrorDetails;
  };
  step_skipped: { stepId: string; action: string; reason: string };
  step_empty: { stepId: string; action: string; message: string };
  recovery_decision: {
    stepId: string;
    action: string;
    decision: "retry" | "replan" | "skip" | "ask" | "abort";
    reason: string;
  };
  audit_upload_succeeded: { uploadedRows: number };
  audit_upload_failed: { queuedRows: number; message: string };
  clarification_needed: {
    stepId: string;
    question: string;
    options: string[];
    resume: (answer: string) => void;
  };
  workflow_finished: { outcome: WorkflowOutcome; durationMs: number };
};

export type WorkflowEvent = {
  [K in keyof WorkflowEventMap]: { type: K; payload: WorkflowEventMap[K] };
}[keyof WorkflowEventMap];

type EventListener = (payload: unknown) => void;

export class WorkflowEventEmitter {
  private readonly listeners = new Map<keyof WorkflowEventMap, Set<EventListener>>();

  on<K extends keyof WorkflowEventMap>(
    event: K,
    listener: (payload: WorkflowEventMap[K]) => void
  ): () => void {
    const listeners = this.listeners.get(event) ?? new Set<EventListener>();
    const wrapped: EventListener = (payload) =>
      listener(payload as WorkflowEventMap[K]);
    listeners.add(wrapped);
    this.listeners.set(event, listeners);

    return () => {
      listeners.delete(wrapped);
      if (listeners.size === 0) this.listeners.delete(event);
    };
  }

  emit<K extends keyof WorkflowEventMap>(
    event: K,
    payload: WorkflowEventMap[K]
  ): void {
    this.listeners.get(event)?.forEach((listener) => listener(payload));
  }
}

export interface RunWorkflowOptions {
  store?: ActionStore;
  eventEmitter?: WorkflowEventEmitter;
  signal?: AbortSignal;
  stepDelayMs?: number;
  stepTimeoutMs?: number;
  forceApiFailure?: boolean;
  forceVerifyFailure?: boolean;
  onFailure?: (
    context: StepFailureContext
  ) => FailureDecision | Promise<FailureDecision>;
}

export interface WorkflowResult {
  outcome: WorkflowOutcome;
  steps: StepExecutionResult[];
  events: WorkflowEvent[];
  durationMs: number;
  clarificationAnswers: Record<string, string>;
}

class WorkflowExecutionError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "WorkflowExecutionError";
  }
}

class WorkflowCancelledError extends Error {
  constructor() {
    super("Workflow cancelled.");
    this.name = "WorkflowCancelledError";
  }
}

class WorkflowTimeoutError extends WorkflowExecutionError {
  constructor(timeoutMs: number) {
    super("STEP_TIMEOUT", `Step exceeded the ${timeoutMs}ms timeout.`);
    this.name = "WorkflowTimeoutError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeError(
  error: unknown,
  fallbackCode = "ACTION_FAILED"
): WorkflowErrorDetails {
  if (error instanceof WorkflowExecutionError) {
    return { code: error.code, message: error.message };
  }

  if (typeof error === "string") {
    try {
      const parsed: unknown = JSON.parse(error);
      if (isRecord(parsed)) return normalizeError(parsed, fallbackCode);
    } catch {
      return { code: fallbackCode, message: error };
    }
    return { code: fallbackCode, message: error };
  }

  if (isRecord(error)) {
    const body = isRecord(error.body) ? error.body : error;
    const code = typeof body.code === "string" ? body.code : fallbackCode;
    const message =
      typeof body.message === "string"
        ? body.message
        : typeof body.error === "string"
          ? body.error
          : "The action failed.";
    return { code, message };
  }

  return {
    code: fallbackCode,
    message: error instanceof Error ? error.message : "The action failed.",
  };
}

function assertActionSuccess(result: ActionResult): void {
  if (!result.ok) {
    throw new WorkflowExecutionError(
      result.code ?? "ACTION_FAILED",
      result.error ?? result.message ?? "The action reported a failure."
    );
  }
}

function sleep(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new WorkflowCancelledError());
  if (delayMs <= 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(new WorkflowCancelledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  stopAttempt: () => void
): Promise<T> {
  if (signal?.aborted) {
    stopAttempt();
    return Promise.reject(new WorkflowCancelledError());
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const timer = setTimeout(() => {
      stopAttempt();
      cleanup();
      reject(new WorkflowTimeoutError(timeoutMs));
    }, timeoutMs);
    const onAbort = () => {
      stopAttempt();
      cleanup();
      reject(new WorkflowCancelledError());
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      }
    );
  });
}

function abortable<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  if (signal.aborted) return Promise.reject(new WorkflowCancelledError());

  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(new WorkflowCancelledError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    operation.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      }
    );
  });
}

function waitForClarification(
  step: WorkflowStep,
  emitClarification: (
    payload: WorkflowEventMap["clarification_needed"]
  ) => void,
  signal?: AbortSignal
): Promise<{ answer: string } | { cancelled: true }> {
  if (signal?.aborted) return Promise.resolve({ cancelled: true });

  const question =
    typeof step.params.question === "string" ? step.params.question : "";
  const options = Array.isArray(step.params.options)
    ? step.params.options.filter((option): option is string => typeof option === "string")
    : [];

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { answer: string } | { cancelled: true }) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => finish({ cancelled: true });

    signal?.addEventListener("abort", onAbort, { once: true });
    emitClarification({
      stepId: step.stepId,
      question,
      options,
      resume: (answer) => finish({ answer }),
    });
  });
}

function skippedResult(step: WorkflowStep, reason: string): StepExecutionResult {
  return {
    stepId: step.stepId,
    action: step.action,
    status: "skipped",
    durationMs: 0,
    errors: [],
    reason,
  };
}

export async function runWorkflow(
  workflow: WorkflowStep[],
  options: RunWorkflowOptions = {}
): Promise<WorkflowResult> {
  const store = options.store ?? appStore;
  const emitter = options.eventEmitter ?? new WorkflowEventEmitter();
  const startedAt = Date.now();
  const emittedEvents: WorkflowEvent[] = [];
  const results: StepExecutionResult[] = [];
  const completedSteps: WorkflowStep[] = [];
  const clarificationAnswers: Record<string, string> = {};
  const executionQueue = [...workflow];
  let forceApiFailure = options.forceApiFailure ?? false;
  let forceVerifyFailure = options.forceVerifyFailure ?? false;
  let cancelled = options.signal?.aborted ?? false;
  let abortedAfterFailure = false;

  const emit = <K extends keyof WorkflowEventMap>(
    type: K,
    payload: WorkflowEventMap[K]
  ) => {
    emittedEvents.push({ type, payload } as WorkflowEvent);
    emitter.emit(type, payload);
  };

  emit("workflow_started", { totalSteps: executionQueue.length });
  emit("planner_steps", { workflow: executionQueue });

  let queueIndex = 0;
  while (queueIndex < executionQueue.length) {
    const step = executionQueue[queueIndex];
    if (cancelled || options.signal?.aborted) {
      cancelled = true;
      emit("step_skipped", {
        stepId: step.stepId,
        action: step.action,
        reason: "Workflow cancelled.",
      });
      results.push(skippedResult(step, "Workflow cancelled."));
      queueIndex += 1;
      continue;
    }

    if (step.status !== "allowed" && step.status !== "auto_added") {
      emit("step_skipped", {
        stepId: step.stepId,
        action: step.action,
        reason: step.reason,
      });
      results.push(skippedResult(step, step.reason));
      queueIndex += 1;
      continue;
    }

    const stepStartedAt = Date.now();
    const errors: WorkflowErrorDetails[] = [];
    let params = { ...step.params };
    let attempt = 0;
    let completed = false;
    let resumedWithParams = false;
    const previousState = store.getState();

    while (!completed) {
      attempt += 1;
      emit("step_started", { stepId: step.stepId, action: step.action, attempt });
      let attemptActive = true;

      try {
        let actionResult: ActionResult | undefined;
        const operation = async () => {
          if (forceApiFailure) {
            forceApiFailure = false;
            throw new WorkflowExecutionError(
              "FORCED_API_FAILURE",
              "Forced API failure for demonstration."
            );
          }

          const action = getAction(step.action);
          if (!action) {
            throw new WorkflowExecutionError(
              "UNKNOWN_ACTION",
              `Action '${step.action}' is not registered.`
            );
          }

          const result = await action.effect(params, store);
          actionResult = result;
          if (!attemptActive || options.signal?.aborted) {
            throw new WorkflowCancelledError();
          }
          assertActionSuccess(result);

          await sleep(options.stepDelayMs ?? 500, options.signal);
          if (!attemptActive || options.signal?.aborted) {
            throw new WorkflowCancelledError();
          }

          emit("step_verifying", {
            stepId: step.stepId,
            action: step.action,
            attempt,
          });
          if (forceVerifyFailure) {
            forceVerifyFailure = false;
            throw new WorkflowExecutionError(
              "FORCED_VERIFY_FAILURE",
              "Forced state verification failure for demonstration."
            );
          }
          const verified = verifyStep({ action: step.action, params }, store);
          if (!verified) {
            throw new WorkflowExecutionError(
              "VERIFICATION_FAILED",
              `State verification failed for action '${step.action}'.`
            );
          }
        };

        await withTimeout(
          operation(),
          options.stepTimeoutMs ?? 8_000,
          options.signal,
          () => {
            attemptActive = false;
          }
        );

        if (actionResult?.kind === "empty") {
          const message =
            actionResult.message ??
            "No results were found. Would you like to widen the date range?";
          emit("step_empty", {
            stepId: step.stepId,
            action: step.action,
            message,
          });
          const response = await waitForClarification(
            {
              ...step,
              params: {
                question: `${message} Would you like to widen the date range?`,
                options: ["Widen the date range", "Keep the current date range"],
              },
            },
            (payload) => emit("clarification_needed", payload),
            options.signal
          );
          if ("cancelled" in response) {
            store.getState().clearClarification();
            throw new WorkflowCancelledError();
          }
          clarificationAnswers[step.stepId] = response.answer;
          store.getState().clearClarification();
        }

        if (step.action === "ask_clarification") {
          const response = await waitForClarification(
            step,
            (payload) => emit("clarification_needed", payload),
            options.signal
          );
          if ("cancelled" in response) {
            store.getState().clearClarification();
            throw new WorkflowCancelledError();
          }
          clarificationAnswers[step.stepId] = response.answer;
          store.getState().clearClarification();
        }

        const durationMs = Date.now() - stepStartedAt;
        emit("step_succeeded", {
          stepId: step.stepId,
          action: step.action,
          attempt,
          durationMs,
        });
        results.push({
          stepId: step.stepId,
          action: step.action,
          status: "success",
          durationMs,
          errors,
        });
        completedSteps.push(step);
        completed = true;
      } catch (error) {
        attemptActive = false;
        if (error instanceof WorkflowCancelledError || options.signal?.aborted) {
          cancelled = true;
          emit("step_skipped", {
            stepId: step.stepId,
            action: step.action,
            reason: "Workflow cancelled.",
          });
          results.push({
            stepId: step.stepId,
            action: step.action,
            status: "skipped",
            durationMs: Date.now() - stepStartedAt,
            errors,
          });
          break;
        }

        const details = normalizeError(error);
        errors.push(details);
        emit("step_failed", {
          stepId: step.stepId,
          action: step.action,
          attempt,
          error: details,
        });

        const failureContext: StepFailureContext = {
          step,
          params,
          error: details,
          attempt,
          store,
          previousState,
          completedSteps: [...completedSteps],
          eventEmitter: emitter,
          emitRecoveryDecision: (decision, reason) =>
            emit("recovery_decision", {
              stepId: step.stepId,
              action: step.action,
              decision,
              reason,
            }),
          emitPlannedSteps: (plannedWorkflow) =>
            emit("planner_steps", { workflow: plannedWorkflow }),
          requestClarification: async (question, optionsList) => {
            const response = await waitForClarification(
              {
                ...step,
                action: "ask_clarification",
                params: { question, options: optionsList },
              },
              (payload) => emit("clarification_needed", payload),
              options.signal
            );
            return "cancelled" in response ? null : response.answer;
          },
        };
        let decision: FailureDecision | undefined;
        if (options.onFailure) {
          try {
            decision = await abortable(
              Promise.resolve(options.onFailure(failureContext)),
              options.signal
            );
          } catch (failureError) {
            if (
              failureError instanceof WorkflowCancelledError ||
              options.signal?.aborted
            ) {
              cancelled = true;
              emit("step_skipped", {
                stepId: step.stepId,
                action: step.action,
                reason: "Workflow cancelled.",
              });
              results.push({
                stepId: step.stepId,
                action: step.action,
                status: "skipped",
                durationMs: Date.now() - stepStartedAt,
                errors,
                reason: "Workflow cancelled.",
              });
              break;
            }
            const failureDetails = normalizeError(
              failureError,
              "FAILURE_HANDLER_FAILED"
            );
            errors.push(failureDetails);
            emit("step_failed", {
              stepId: step.stepId,
              action: step.action,
              attempt,
              error: failureDetails,
            });
            decision = "abort";
          }
        } else if (details.code === "STEP_TIMEOUT" && attempt === 1) {
          decision = "retry";
        } else {
          decision = "abort";
        }

        if (options.signal?.aborted) {
          cancelled = true;
          emit("step_skipped", {
            stepId: step.stepId,
            action: step.action,
            reason: "Workflow cancelled.",
          });
          results.push({
            stepId: step.stepId,
            action: step.action,
            status: "skipped",
            durationMs: Date.now() - stepStartedAt,
            errors,
            reason: "Workflow cancelled.",
          });
          break;
        }

        if (decision === "skip") {
          emit("step_skipped", {
            stepId: step.stepId,
            action: step.action,
            reason: "Skipped after failure recovery decision.",
          });
          results.push({
            stepId: step.stepId,
            action: step.action,
            status: "skipped",
            durationMs: Date.now() - stepStartedAt,
            errors,
            reason: "Skipped after failure recovery decision.",
          });
          completed = true;
        } else if (decision === "retry" && attempt < 2) {
          continue;
        } else if (
          typeof decision === "object" &&
          decision.type === "resume_with_params" &&
          !resumedWithParams
        ) {
          params = { ...params, ...decision.params };
          resumedWithParams = true;
          continue;
        } else if (decision === "resume_with_params" && !resumedWithParams) {
          params = { ...failureContext.params };
          resumedWithParams = true;
          continue;
        } else if (typeof decision === "object" && decision.type === "replan") {
          results.push({
            stepId: step.stepId,
            action: step.action,
            status: "failed",
            durationMs: Date.now() - stepStartedAt,
            errors,
            reason: "Replaced with a replanned alternative workflow.",
          });
          executionQueue.splice(queueIndex + 1, 0, ...decision.steps);
          completed = true;
        } else {
          results.push({
            stepId: step.stepId,
            action: step.action,
            status: "failed",
            durationMs: Date.now() - stepStartedAt,
            errors,
          });
          abortedAfterFailure = true;
          completed = true;
        }
      }
    }

    if (cancelled || abortedAfterFailure) {
      const reason = cancelled
        ? "Workflow cancelled."
        : "Skipped because workflow execution stopped after a failure.";
      for (const remaining of executionQueue.slice(queueIndex + 1)) {
        emit("step_skipped", {
          stepId: remaining.stepId,
          action: remaining.action,
          reason,
        });
        results.push(skippedResult(remaining, reason));
      }
      break;
    }
    queueIndex += 1;
  }

  const hasUnrecoveredNonSuccess = results.some(
    (result) =>
      result.status !== "success" &&
      result.reason !== "Replaced with a replanned alternative workflow."
  );
  const outcome: WorkflowOutcome = cancelled
    ? "cancelled"
    : abortedAfterFailure
      ? "failed"
      : hasUnrecoveredNonSuccess
        ? "partial"
        : "success";
  const durationMs = Date.now() - startedAt;
  emit("workflow_finished", { outcome, durationMs });

  return {
    outcome,
    steps: results,
    events: emittedEvents,
    durationMs,
    clarificationAnswers,
  };
}
