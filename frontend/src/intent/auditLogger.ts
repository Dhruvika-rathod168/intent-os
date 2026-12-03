import {
  postAuditBatchRequest,
  type AuditLogCreate,
  type AuditStatus,
} from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import {
  runWorkflow,
  WorkflowEventEmitter,
  type RunWorkflowOptions,
  type WorkflowOutcome,
  type WorkflowStep,
  type WorkflowResult,
} from "./executor";

export interface AuditWorkflowContext {
  utterance: string;
  workflow: WorkflowStep[];
  sessionId?: string;
  workflowId?: string;
  userId?: number;
}

export interface AuditLoggerOptions extends AuditWorkflowContext {
  sendBatch?: (rows: AuditLogCreate[]) => Promise<void>;
  getToken?: () => string | null;
  onError?: (error: Error, queuedRows: number) => void;
}

export interface AuditLoggerSubscription {
  flush: () => Promise<void>;
  unsubscribe: () => void;
}

interface RetryBatch {
  userId: number | null;
  rows: AuditLogCreate[];
}

const retryQueue: RetryBatch[] = [];
const activeFlushes = new Map<number | null, Promise<void>>();

function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function getAuditSessionId(): string {
  if (typeof window === "undefined") return createId();
  const key = "webintentos.audit.session-id";
  const existing = window.sessionStorage.getItem(key);
  if (existing) return existing;
  const created = createId();
  window.sessionStorage.setItem(key, created);
  return created;
}

function getOrCreateBatch(userId: number | null): RetryBatch {
  const existing = retryQueue.find((batch) => batch.userId === userId);
  if (existing) return existing;
  const created = { userId, rows: [] };
  retryQueue.push(created);
  return created;
}

function errorFrom(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function permissionResult(step: WorkflowStep): AuditLogCreate["permission_result"] {
  const permissionDenied =
    step.status === "denied" &&
    (Boolean(step.allowedRoles?.length) ||
      /lacks required permission|permission denied/i.test(step.reason));
  if (permissionDenied) {
    return { result: "denied", reason: step.reason };
  }
  if (!step.requiredPermission) {
    return { result: "allowed", reason: "No permission is required for this action." };
  }
  return {
    result: "allowed",
    reason: step.status === "denied"
      ? step.reason
      : `Permission '${step.requiredPermission}' was allowed by the planner.`,
  };
}

function makeStepRow(
  context: AuditWorkflowContext,
  step: WorkflowStep
): AuditLogCreate {
  return {
    session_id: context.sessionId ?? getAuditSessionId(),
    workflow_id: context.workflowId ?? createId(),
    utterance: context.utterance,
    step_id: step.stepId,
    action: step.action,
    params: step.params,
    status:
      step.status === "denied"
        ? "denied"
        : step.status === "skipped_redundant"
          ? "skipped"
          : "skipped",
    permission_result: permissionResult(step),
    verification_result: "not_run",
    recovery_decision: null,
    error: null,
    duration_ms: 0,
    row_type: "step",
    workflow_outcome: null,
    total_steps: null,
  };
}

function updatePlannedRows(
  rows: Map<string, AuditLogCreate>,
  context: AuditWorkflowContext,
  workflow: WorkflowStep[]
): void {
  for (const step of workflow) {
    rows.set(step.stepId, makeStepRow(context, step));
  }
}

function addAttemptError(
  row: AuditLogCreate,
  attempt: number,
  error: { code: string; message: string }
): void {
  const previous = Array.isArray(row.error?.attempts)
    ? row.error.attempts
    : [];
  row.error = { attempts: [...previous, { attempt, ...error }] };
}

function workflowStatus(outcome: WorkflowOutcome): AuditStatus {
  if (outcome === "cancelled") return "cancelled";
  if (outcome === "success") return "success";
  return "failed";
}

function emitUploadFailure(
  emitter: WorkflowEventEmitter,
  options: AuditLoggerOptions,
  error: Error,
  queuedRows: number
): void {
  emitter.emit("audit_upload_failed", {
    queuedRows,
    message: error.message,
  });
  if (options.onError) {
    try {
      options.onError(error, queuedRows);
    } catch (callbackError) {
      console.error("Audit upload error callback failed.", callbackError);
    }
  } else {
    console.error("Audit rows remain queued for retry.", error);
  }
}

async function flushUserQueue(
  emitter: WorkflowEventEmitter,
  options: AuditLoggerOptions,
  userId: number | null
): Promise<void> {
  const active = activeFlushes.get(userId);
  if (active) return active;

  const batchState = getOrCreateBatch(userId);
  const flush = async () => {
    while (batchState.rows.length > 0) {
      const batch = batchState.rows.slice(0, 500);
      try {
        const token = options.getToken?.() ?? useAuthStore.getState().token;
        if (!token) throw new Error("Cannot upload audit rows without an authenticated session.");
        if (options.sendBatch) {
          await options.sendBatch(batch);
        } else {
          await postAuditBatchRequest(token, batch);
        }
        batchState.rows.splice(0, batch.length);
        emitter.emit("audit_upload_succeeded", { uploadedRows: batch.length });
      } catch (error) {
        emitUploadFailure(
          emitter,
          options,
          errorFrom(error),
          batchState.rows.length
        );
        return;
      }
    }
  };

  const pending = flush();
  activeFlushes.set(userId, pending);
  try {
    await pending;
  } finally {
    activeFlushes.delete(userId);
  }
}

export function getQueuedAuditRowCount(userId?: number): number {
  return retryQueue
    .filter((batch) => userId === undefined || batch.userId === userId)
    .reduce((total, batch) => total + batch.rows.length, 0);
}

export function createAuditLogger(
  emitter: WorkflowEventEmitter,
  options: AuditLoggerOptions
): AuditLoggerSubscription {
  const context: AuditWorkflowContext = {
    ...options,
    sessionId: options.sessionId ?? getAuditSessionId(),
    workflowId: options.workflowId ?? createId(),
  };
  const userId = options.userId ?? useAuthStore.getState().user?.id ?? null;
  const rows = new Map<string, AuditLogCreate>();
  const stepStartedAt = new Map<string, number>();
  const verificationAttempts = new Map<string, number>();
  let totalSteps = options.workflow.length;
  let disposed = false;
  let completedUpload = Promise.resolve();

  updatePlannedRows(rows, context, options.workflow);

  const unsubscribers = [
    emitter.on("workflow_started", (event) => {
      totalSteps = event.totalSteps;
    }),
    emitter.on("planner_steps", (event) => {
      updatePlannedRows(rows, context, event.workflow);
    }),
    emitter.on("step_started", (event) => {
      if (!stepStartedAt.has(event.stepId)) {
        stepStartedAt.set(event.stepId, Date.now());
      }
    }),
    emitter.on("step_verifying", (event) => {
      verificationAttempts.set(event.stepId, event.attempt);
    }),
    emitter.on("step_succeeded", (event) => {
      const row = rows.get(event.stepId);
      if (!row) return;
      row.status = "success";
      row.verification_result = "passed";
      row.duration_ms = event.durationMs;
    }),
    emitter.on("step_failed", (event) => {
      const row = rows.get(event.stepId);
      if (!row) return;
      row.status = "failed";
      addAttemptError(row, event.attempt, event.error);
      if (verificationAttempts.get(event.stepId) === event.attempt) {
        row.verification_result = "failed";
      }
      const started = stepStartedAt.get(event.stepId);
      if (started !== undefined) row.duration_ms = Date.now() - started;
    }),
    emitter.on("step_skipped", (event) => {
      const row = rows.get(event.stepId);
      if (!row) return;
      if (row.status === "denied") return;
      row.status =
        /cancel/i.test(event.reason) && stepStartedAt.has(event.stepId)
          ? "cancelled"
          : "skipped";
      row.duration_ms = Date.now() - (stepStartedAt.get(event.stepId) ?? Date.now());
    }),
    emitter.on("recovery_decision", (event) => {
      const row = rows.get(event.stepId);
      if (!row) return;
      row.recovery_decision = event.decision;
      if (event.decision === "abort" && row.status !== "denied") {
        row.status = "failed";
      }
    }),
    emitter.on("workflow_finished", (event) => {
      const stepRows = [...rows.values()];
      const summary: AuditLogCreate = {
        session_id: context.sessionId!,
        workflow_id: context.workflowId!,
        utterance: context.utterance,
        step_id: null,
        action: null,
        params: {},
        status: workflowStatus(event.outcome),
        permission_result: null,
        verification_result: "not_run",
        recovery_decision: null,
        error: null,
        duration_ms: event.durationMs,
        row_type: "workflow_summary",
        workflow_outcome: event.outcome,
        total_steps: totalSteps,
      };
      getOrCreateBatch(userId).rows.push(...stepRows, summary);
      completedUpload = flushUserQueue(emitter, options, userId);
    }),
  ];

  return {
    flush: async () => completedUpload,
    unsubscribe: () => {
      if (disposed) return;
      disposed = true;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    },
  };
}

export async function runAuditedWorkflow(
  workflow: WorkflowStep[],
  context: Omit<AuditLoggerOptions, "workflow">,
  options: RunWorkflowOptions = {}
): Promise<WorkflowResult> {
  const emitter = options.eventEmitter ?? new WorkflowEventEmitter();
  const logger = createAuditLogger(emitter, { ...context, workflow });
  try {
    const result = await runWorkflow(workflow, {
      ...options,
      eventEmitter: emitter,
    });
    await logger.flush();
    return result;
  } finally {
    logger.unsubscribe();
  }
}
