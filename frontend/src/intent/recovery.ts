import {
  ApiClientError,
  planIntentRequest,
  replanIntentRequest,
  type IntentAppState,
  type IntentPlanResponse,
  type IntentReplanRequest,
  type IntentStep,
  type UserRole,
} from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { getAction } from "./registry";
import type {
  FailureDecision,
  StepFailureContext,
  WorkflowStep,
} from "./executor";

export interface RecoveryDependencies {
  utterance: string;
  requestReplan?: (
    payload: IntentReplanRequest
  ) => ReturnType<typeof replanIntentRequest>;
  requestPlan?: (
    payload: {
      steps: IntentStep[];
      currentAppState: IntentAppState;
      userRole: UserRole;
    }
  ) => Promise<IntentPlanResponse>;
  getCurrentAppState?: (
    state: ReturnType<StepFailureContext["store"]["getState"]>
  ) => IntentAppState;
  getUserRole?: () => UserRole;
  clarificationOptions?: (context: StepFailureContext) => string[];
  paramsFromAnswer?: (
    context: StepFailureContext,
    answer: string
  ) => Record<string, unknown> | null;
  onAbort?: (context: StepFailureContext, reason: string) => void | Promise<void>;
}

function errorText(context: StepFailureContext): string {
  return `${context.error.code} ${context.error.message}`;
}

function isPermissionOrValidationError(context: StepFailureContext): boolean {
  return isPermissionError(context) || isValidationError(context);
}

function isPermissionError(context: StepFailureContext): boolean {
  const { code, message } = context.error;
  return (
    code === "403" ||
    /\b403\b|permission_denied|forbidden/i.test(code) ||
    /^permission denied/i.test(message) ||
    /\b403\b/.test(message)
  );
}

function isValidationError(context: StepFailureContext): boolean {
  const { code, message } = context.error;
  return (
    code === "422" ||
    /\b422\b|validation_error/i.test(code) ||
    /\b422\b|validation error/i.test(message)
  );
}

function needsClarification(context: StepFailureContext): boolean {
  const action = getAction(context.step.action);
  const missingRequiredParam = action?.params.required?.some(
    (name) => context.params[name] === undefined || context.params[name] === null
  );
  return (
    Boolean(missingRequiredParam) ||
    /ambiguous|multiple matches?|which\b.*\?|missing|required parameter|need .* (?:id|details)/i.test(
      errorText(context)
    )
  );
}

function defaultClarificationOptions(): string[] {
  return ["Provide a transaction ID", "Cancel recovery"];
}

function defaultParamsFromAnswer(
  context: StepFailureContext,
  answer: string
): Record<string, unknown> | null {
  const id = answer.trim().match(/^(?:TXN-)?(\d+)$/i)?.[1];
  if (
    id &&
    ["open_transaction", "get_root_cause", "find_related_events", "export_report"].includes(
      context.step.action
    )
  ) {
    return { id: Number(id) };
  }
  if (
    ["filter_transactions", "find_failed_transactions"].includes(
      context.step.action
    )
  ) {
    return { search: answer };
  }
  return null;
}

function currentAppState(
  state: ReturnType<StepFailureContext["store"]["getState"]>
): IntentAppState {
  return {
    route: state.currentRoute,
    filters: { ...state.filters },
    selectedTransactionId: state.selectedTransactionId,
    selectedProductIds: [...state.selectedProductIds],
    activeReportId: state.activeReportId,
    selectedTransactionStatus: state.selectedTransaction?.status ?? null,
  };
}

function currentUserRole(): UserRole {
  const role = useAuthStore.getState().user?.role;
  if (!role) throw new Error("Cannot recover an intent without an authenticated role.");
  return role;
}

function authenticatedToken(): string {
  const token = useAuthStore.getState().token;
  if (!token) throw new Error("Cannot recover an intent without an authenticated session.");
  return token;
}

function intentStep(step: WorkflowStep): IntentStep {
  return { action: step.action, params: step.params, reason: step.reason };
}

function completedSummary(context: StepFailureContext): string {
  if (context.completedSteps.length === 0) return "No prior steps completed.";
  const actions = context.completedSteps.map((step) =>
    step.action.replace(/_/g, " ")
  );
  return `Completed: ${actions.join(", ")}.`;
}

function plannedWorkflow(plan: IntentPlanResponse): WorkflowStep[] {
  return plan.workflow
    .map((step) => ({
      stepId: `replan-${step.stepId}`,
      action: step.action,
      params: step.params,
      status: step.status,
      reason: step.reason,
      requiredPermission: step.requiredPermission,
      allowedRoles: step.allowedRoles,
    }));
}

function plannedSteps(plan: IntentPlanResponse): WorkflowStep[] {
  const executableIds = new Set(
    plan.partial_executable_prefix.map((stepId) => `replan-${stepId}`)
  );
  return plannedWorkflow(plan).filter(
    (step) =>
      executableIds.has(step.stepId) &&
      (step.status === "allowed" || step.status === "auto_added")
  );
}

function sameFailedStep(
  steps: IntentStep[],
  context: StepFailureContext
): boolean {
  return (
    steps.length === 1 &&
    steps[0].action === context.step.action &&
    JSON.stringify(steps[0].params) === JSON.stringify(context.params)
  );
}

async function restoreConsistentUi(context: StepFailureContext): Promise<void> {
  const state = context.store.getState();
  const action = getAction(context.step.action);
  const actionId = context.step.action;
  const stateChanged =
    (actionId === "navigate_to" &&
      state.currentRoute !== context.previousState.currentRoute) ||
    (["filter_transactions", "find_failed_transactions"].includes(actionId) &&
      JSON.stringify(state.filters) !==
        JSON.stringify(context.previousState.filters)) ||
    (actionId === "open_transaction" &&
      (state.drawerOpen !== context.previousState.drawerOpen ||
        state.selectedTransactionId !==
          context.previousState.selectedTransactionId)) ||
    (actionId === "select_products" &&
      JSON.stringify(state.selectedProductIds) !==
        JSON.stringify(context.previousState.selectedProductIds)) ||
    (actionId === "compare_products" &&
      state.comparisonOpen !== context.previousState.comparisonOpen) ||
    (actionId === "ask_clarification" &&
      state.clarification !== context.previousState.clarification);
  if (action?.undo && stateChanged) {
    await action.undo(context.params, context.store, context.previousState);
  }

  const openedDrawerForFailedStep = [
    "open_transaction",
    "get_root_cause",
    "find_related_events",
  ].includes(context.step.action);
  if (
    openedDrawerForFailedStep &&
    !context.previousState.drawerOpen &&
    state.drawerOpen
  ) {
    state.closeDrawer();
  }

  if (context.step.action === "generate_report") {
    state.setReportDraft(context.previousState.reportDraft);
    state.setActiveReport(context.previousState.activeReportId);
  }
}

export function createRecoveryHandler(
  deps: RecoveryDependencies
): (context: StepFailureContext) => Promise<FailureDecision> {
  let hasReplanned = false;

  return async (context) => {
    const emitDecision = context.emitRecoveryDecision;
    const nonRetryable = isPermissionOrValidationError(context);

    if (!nonRetryable && context.attempt === 1) {
      emitDecision("retry", "Retry the failed step once.");
      return "retry";
    }

    let replanFailure: string | null = null;
    if (!nonRetryable && !hasReplanned) {
      hasReplanned = true;
      emitDecision("replan", "Retry failed; requesting a permission-checked alternative.");
      try {
        const state = context.store.getState();
        const appState = deps.getCurrentAppState
          ? deps.getCurrentAppState(state)
          : currentAppState(state);
        const role = deps.getUserRole?.() ?? currentUserRole();
        const request: IntentReplanRequest = {
          utterance: deps.utterance,
          failedStep: {
            action: context.step.action,
            params: context.params,
            error: context.error,
          },
          completedSteps: context.completedSteps.map(intentStep),
          currentAppState: appState,
          userRole: role,
        };
        const response = deps.requestReplan
          ? await deps.requestReplan(request)
          : await replanIntentRequest(authenticatedToken(), request);

        if (sameFailedStep(response.steps, context)) {
          throw new Error("The alternative plan repeated the failed step unchanged.");
        }

        const planRequest = {
          steps: response.steps,
          currentAppState: appState,
          userRole: role,
        };
        const planned = deps.requestPlan
          ? await deps.requestPlan(planRequest)
          : await planIntentRequest(authenticatedToken(), planRequest);
        context.emitPlannedSteps(plannedWorkflow(planned));
        const steps = plannedSteps(planned);

        if (response.needs_clarification && response.steps.some((step) => step.action === "ask_clarification")) {
          emitDecision(
            "ask",
            response.clarification_question ?? "The alternative plan needs clarification."
          );
        }

        if (steps.length > 0) {
          return { type: "replan", steps };
        }

        const question =
          response.clarification_question ??
          planned.clarification_question ??
          planned.summary;
        if (response.needs_clarification || planned.needs_clarification || planned.blocked) {
          emitDecision("ask", question);
          const options = deps.clarificationOptions?.(context) ??
            defaultClarificationOptions();
          const answer = await context.requestClarification(question, options);
          if (answer !== null) {
            const params =
              deps.paramsFromAnswer?.(context, answer) ??
              defaultParamsFromAnswer(context, answer);
            if (params && Object.keys(params).length > 0) {
              emitDecision("retry", "Resume with the user's clarified parameters.");
              return { type: "resume_with_params", params };
            }
          }
          replanFailure = "Clarification did not provide usable action parameters.";
        } else {
          replanFailure = planned.summary || "No executable alternative was available.";
        }
      } catch (error) {
        replanFailure =
          error instanceof ApiClientError || error instanceof Error
            ? error.message
            : "The alternative plan could not be validated.";
      }
    }

    if (nonRetryable) {
      if (needsClarification(context)) {
        const question = `I need more information to correct this action: ${context.error.message}`;
        emitDecision("ask", question);
        const answer = await context.requestClarification(
          question,
          deps.clarificationOptions?.(context) ??
            defaultClarificationOptions()
        );
        if (answer !== null && !isPermissionError(context)) {
          const params =
            deps.paramsFromAnswer?.(context, answer) ??
            defaultParamsFromAnswer(context, answer);
          if (params && Object.keys(params).length > 0) {
            emitDecision("retry", "Resume with the user's clarified parameters.");
            return { type: "resume_with_params", params };
          }
        }
      }
      const reason = `Cannot retry this permission or validation error: ${context.error.message}. ${completedSummary(
        context
      )}`;
      emitDecision("abort", reason);
      await restoreConsistentUi(context);
      await deps.onAbort?.(context, reason);
      return "abort";
    }

    const action = getAction(context.step.action);
    if (action?.optional) {
      const reason = `Skipping optional action '${context.step.action}' after recovery failed${
        replanFailure ? `: ${replanFailure}` : "."
      }`;
      emitDecision("skip", reason);
      return "skip";
    }

    if (needsClarification(context)) {
      const question = `I need more information to continue: ${context.error.message}`;
      emitDecision("ask", question);
      const answer = await context.requestClarification(
        question,
        deps.clarificationOptions?.(context) ??
          defaultClarificationOptions()
      );
      if (answer !== null) {
        const params =
          deps.paramsFromAnswer?.(context, answer) ??
          defaultParamsFromAnswer(context, answer);
        if (params && Object.keys(params).length > 0) {
          emitDecision("retry", "Resume with the user's clarified parameters.");
          return { type: "resume_with_params", params };
        }
      }
    }

    const reason = `Recovery stopped after '${context.step.action}' failed: ${context.error.message}. ${completedSummary(
      context
    )}${replanFailure ? ` ${replanFailure}` : ""}`;
    emitDecision("abort", reason);
    await restoreConsistentUi(context);
    await deps.onAbort?.(context, reason);
    return "abort";
  };
}
