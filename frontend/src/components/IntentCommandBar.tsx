import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { getAction } from "../intent/registry";
import {
  answerClarification,
  cancelWorkflow,
  closeIntentBar,
  executeWorkflow,
  openIntentBar,
  replanEditedWorkflow,
  submitIntent,
} from "../intent/orchestrator";
import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";

const CONTROL_CLASSES =
  "rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none transition focus-visible:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-400/50";
const BUTTON_CLASSES =
  "rounded-md border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 outline-none transition hover:bg-slate-800 focus-visible:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-400/50 disabled:cursor-not-allowed disabled:opacity-40";

function actionLabel(action: string): string {
  return action.replace(/_/g, " ");
}

function statusLabel(status: string): string {
  if (status === "already_satisfied") return "Already satisfied";
  if (status === "auto_added") return "Auto-added";
  return status.replace(/_/g, " ");
}

export default function IntentCommandBar() {
  const open = useAppStore((state) => state.intentBarOpen);
  const utterance = useAppStore((state) => state.utterance);
  const phase = useAppStore((state) => state.phase);
  const parsedPlan = useAppStore((state) => state.parsedPlan);
  const workflow = useAppStore((state) => state.workflow);
  const stepStatuses = useAppStore((state) => state.stepStatuses);
  const outcome = useAppStore((state) => state.outcome);
  const autoRun = useAppStore((state) => state.autoRun);
  const clarification = useAppStore((state) => state.clarification);
  const recoveryMessage = useAppStore((state) => state.recoveryMessage);
  const intentError = useAppStore((state) => state.intentError);
  const planBlocked = useAppStore((state) => state.planBlocked);
  const currentWorkflowId = useAppStore((state) => state.currentWorkflowId);
  const currentRoute = useAppStore((state) => state.currentRoute);
  const editingWorkflow = useAppStore((state) => state.editingWorkflow);
  const transactions = useAppStore((state) => state.transactions);
  const dashboardTransactions = useAppStore((state) => state.dashboardTransactions);
  const setUtterance = useAppStore((state) => state.setUtterance);
  const setAutoRun = useAppStore((state) => state.setAutoRun);
  const setEditingWorkflow = useAppStore((state) => state.setEditingWorkflow);
  const updateWorkflowStepParams = useAppStore(
    (state) => state.updateWorkflowStepParams
  );
  const removeWorkflowStep = useAppStore((state) => state.removeWorkflowStep);
  const user = useAuthStore((state) => state.user);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const answerRef = useRef<HTMLInputElement>(null);

  const failedTransaction = [...transactions, ...dashboardTransactions].find(
    (transaction) => transaction.status === "failed"
  );
  const exampleIntents = [
    ...(failedTransaction
      ? [`Find why payment #${failedTransaction.id} failed`]
      : []),
    "Compare the top 3 rated products",
    "Prepare last month's failure report",
    "Export last month's report",
    "Show me problems",
  ];

  useEffect(() => {
    const onGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        user &&
        useAppStore.getState().currentRoute !== "/login" &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        if (useAppStore.getState().intentBarOpen) closeIntentBar();
        else openIntentBar();
      }
    };
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [user]);

  useEffect(() => {
    if (open) {
      if (phase === "clarifying") answerRef.current?.focus();
      else inputRef.current?.focus();
    }
  }, [open, phase, clarification]);

  useEffect(() => {
    if (open && currentRoute === "/login") closeIntentBar();
  }, [currentRoute, open]);

  if (!open || !user || currentRoute === "/login") {
    return null;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitIntent(utterance);
  };

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeIntentBar();
      return;
    }
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusable = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const target = event.target as HTMLElement;
    if (event.shiftKey && (document.activeElement === first || target === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || target === last)) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && chipRefs.current[0]) {
      event.preventDefault();
      chipRefs.current[0].focus();
    }
  };

  const selectExample = (example: string) => {
    setUtterance(example);
    void submitIntent(example);
  };

  const renderTimeline = () => (
    <ol
      data-testid="workflow-timeline"
      aria-label="Planned workflow steps"
      className="relative ml-2 space-y-3 border-l border-slate-700 pl-5"
    >
      {workflow.map((step, index) => {
        const status = stepStatuses[step.stepId] ?? "pending";
        const permissionStatus =
          step.status === "skipped_redundant"
            ? "already_satisfied"
            : step.status;
        const editableParams = Object.entries(step.params).filter(
          ([key, value]) =>
            (key === "id" || key.includes("date") || typeof value === "string" ||
              typeof value === "number") &&
            (value === null || ["string", "number"].includes(typeof value))
        );
        return (
          <li
            key={step.stepId}
            data-testid={`workflow-step-${step.stepId}`}
            className="relative rounded-lg border border-slate-800 bg-slate-900/80 p-3 transition-colors duration-300"
          >
            <span
              aria-hidden="true"
              className="absolute -left-[1.65rem] top-4 h-2.5 w-2.5 rounded-full border border-slate-500 bg-slate-900"
            />
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold capitalize text-slate-100">
                  {index + 1}. {actionLabel(step.action)}
                </p>
                <p className="mt-1 text-[11px] leading-5 text-slate-400">
                  {step.reason}
                </p>
              </div>
              <span
                data-testid={`step-status-${step.stepId}`}
                role="status"
                aria-label={`Step ${index + 1} status: ${statusLabel(status)}`}
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] capitalize ${
                  status === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : status === "failed" || status === "denied"
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                      : status === "running" || status === "verifying"
                        ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                        : "border-slate-700 bg-slate-800 text-slate-300"
                }`}
              >
                {statusLabel(status)}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
              <span
                role="img"
                aria-label={`Permission ${statusLabel(permissionStatus)}`}
                title={step.requiredPermission ?? "No permission required"}
                data-testid={`permission-status-${step.stepId}`}
              >
                {permissionStatus === "denied"
                  ? "⊘ Denied"
                  : permissionStatus === "auto_added"
                    ? "＋ Auto-added"
                    : permissionStatus === "already_satisfied"
                      ? "✓ Already satisfied"
                      : "✓ Allowed"}
              </span>
              {step.status === "denied" && (
                <span data-testid={`permission-details-${step.stepId}`}>
                  Requires {step.requiredPermission ?? "additional permission"}
                  {step.allowedRoles?.length
                    ? `; allowed roles: ${step.allowedRoles.join(", ")}`
                    : ""}
                </span>
              )}
            </div>
            {editingWorkflow && (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                {editableParams.map(([key, value]) => (
                  <label
                    key={key}
                    className="min-w-28 flex-1 text-[10px] text-slate-400"
                  >
                    <span className="mb-1 block">{key.replace(/_/g, " ")}</span>
                    <input
                      aria-label={`${key.replace(/_/g, " ")} for ${actionLabel(step.action)}`}
                      type={
                        key.includes("date")
                          ? "date"
                          : key === "id" || typeof value === "number"
                            ? "number"
                            : "text"
                      }
                      value={value == null ? "" : String(value)}
                      onChange={(event) => {
                        const nextValue =
                          event.target.type === "number"
                            ? Number(event.target.value)
                            : event.target.value;
                        updateWorkflowStepParams(step.stepId, {
                          ...step.params,
                          [key]: nextValue,
                        });
                      }}
                      className={`${CONTROL_CLASSES} w-full py-1.5 text-xs`}
                    />
                  </label>
                ))}
                {getAction(step.action)?.optional && (
                  <button
                    type="button"
                    data-testid={`remove-step-${step.stepId}`}
                    onClick={() => removeWorkflowStep(step.stepId)}
                    className={BUTTON_CLASSES}
                  >
                    Remove optional
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  const isExecutionPhase =
    phase === "planned" ||
    phase === "running" ||
    phase === "clarifying" ||
    phase === "finished";

  return (
    <div
      data-testid="intent-bar"
      className="pointer-events-none fixed inset-0 z-50"
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-label="Intent workflow"
        aria-modal="false"
        onKeyDown={handlePanelKeyDown}
        className={`pointer-events-auto absolute right-4 top-16 flex max-h-[calc(100vh-5rem)] w-[min(30rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-950 shadow-2xl shadow-black/50 ${
          phase === "running" ? "max-h-[calc(100vh-5rem)]" : ""
        }`}
      >
        <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white">WebIntentOS</span>
            <span className="text-[10px] text-slate-500">Intent workflow</span>
            {parsedPlan && (
              <span
                data-testid="plan-source"
                className="rounded-full border border-slate-700 px-2 py-0.5 text-[10px] text-sky-300"
              >
                {parsedPlan.source === "llm" ? "AI" : "Fallback"}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close intent bar"
            onClick={closeIntentBar}
            className={`${BUTTON_CLASSES} border-transparent px-2 py-1`}
          >
            ×
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto p-4">
          <form
            aria-label="Intent command"
            onSubmit={handleSubmit}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              data-testid="intent-input"
              aria-label="Describe your goal"
              placeholder="What would you like to do?"
              value={utterance}
              onChange={(event) => setUtterance(event.target.value)}
              onKeyDown={handleInputKeyDown}
              disabled={phase === "running"}
              className={`${CONTROL_CLASSES} min-w-0 flex-1`}
            />
            <button
              type="submit"
              data-testid="intent-submit"
              aria-label="Submit intent"
              disabled={!utterance.trim() || phase === "understanding" || phase === "running"}
              className="rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 outline-none transition hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Go
            </button>
          </form>

          {phase === "idle" && utterance.length === 0 && (
            <div data-testid="intent-examples" className="space-y-2">
              <p className="text-[11px] text-slate-400">Try an example</p>
              <div className="flex flex-wrap gap-2">
                {exampleIntents.map((example, index) => (
                  <button
                    key={example}
                    ref={(element) => {
                      chipRefs.current[index] = element;
                    }}
                    type="button"
                    data-testid="intent-chip"
                    onClick={() => selectExample(example)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "ArrowDown" ||
                        event.key === "ArrowUp" ||
                        event.key === "ArrowRight" ||
                        event.key === "ArrowLeft"
                      ) {
                        event.preventDefault();
                        const direction =
                          event.key === "ArrowDown" || event.key === "ArrowRight"
                            ? 1
                            : -1;
                        const next =
                          (index + direction + exampleIntents.length) %
                          exampleIntents.length;
                        if (direction < 0 && index === 0) {
                          inputRef.current?.focus();
                        } else {
                          chipRefs.current[next]?.focus();
                        }
                      } else if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        selectExample(example);
                      }
                    }}
                    className={`${BUTTON_CLASSES} text-left text-[11px]`}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          )}

          {phase === "understanding" && (
            <div
              role="status"
              aria-live="polite"
              data-testid="intent-understanding"
              className="flex items-center gap-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-3 text-xs text-sky-200"
            >
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-sky-300/30 border-t-sky-300"
              />
              Understanding intent...
            </div>
          )}

          {intentError && (
            <div
              role="alert"
              data-testid="intent-error"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {intentError}
            </div>
          )}

          {isExecutionPhase && workflow.length > 0 && (
            <section aria-label="Workflow details" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold text-slate-100">
                  {phase === "planned"
                    ? "Planned workflow"
                    : phase === "finished"
                      ? "Workflow results"
                      : "Live workflow"}
                </h2>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    data-testid="autorun-toggle"
                    aria-label="Auto-run when the plan has no denied steps"
                    checked={autoRun}
                    onChange={(event) => setAutoRun(event.target.checked)}
                    className="accent-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
                  />
                  Auto-run
                </label>
              </div>
              {renderTimeline()}
              {recoveryMessage && (
                <div
                  data-testid="recovery-message"
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-[11px] text-amber-200"
                >
                  <strong>{recoveryMessage.decision}:</strong> {recoveryMessage.reason}
                </div>
              )}
              {phase === "planned" && (
                <div className="flex flex-wrap gap-2">
                  {!editingWorkflow ? (
                    <>
                      <button
                        type="button"
                        data-testid="run-button"
                        onClick={() => void executeWorkflow(false)}
                        className="rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300"
                      >
                        Run
                      </button>
                      {planBlocked && (
                        <button
                          type="button"
                          data-testid="run-safe-button"
                          onClick={() => void executeWorkflow(true)}
                          className={BUTTON_CLASSES}
                        >
                          Run safe steps only
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="edit-button"
                        onClick={() => setEditingWorkflow(true)}
                        className={BUTTON_CLASSES}
                      >
                        Edit
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-testid="replan-button"
                        onClick={() => void replanEditedWorkflow()}
                        className="rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                      >
                        Re-plan
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingWorkflow(false)}
                        className={BUTTON_CLASSES}
                      >
                        Finish editing
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    data-testid="cancel-button"
                    onClick={cancelWorkflow}
                    className={BUTTON_CLASSES}
                  >
                    Cancel
                  </button>
                </div>
              )}
              {(phase === "running" || phase === "clarifying") && (
                <button
                  type="button"
                  data-testid="cancel-button"
                  onClick={cancelWorkflow}
                  className={BUTTON_CLASSES}
                >
                  Cancel
                </button>
              )}
            </section>
          )}

          {phase === "clarifying" && clarification && (
            <section
              data-testid="clarification-card"
              aria-label="Clarification needed"
              className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3"
            >
              <p className="text-xs font-medium text-amber-100">
                {clarification.question}
              </p>
              <div className="flex flex-wrap gap-2">
                {clarification.options.slice(0, 4).map((option) => (
                  <button
                    key={option}
                    type="button"
                    data-testid="clarification-option"
                    onClick={() => void answerClarification(option)}
                    className={BUTTON_CLASSES}
                  >
                    {option}
                  </button>
                ))}
              </div>
              <form
                aria-label="Answer clarification"
                onSubmit={(event) => {
                  event.preventDefault();
                  void answerClarification(answerRef.current?.value ?? "");
                }}
                className="flex gap-2"
              >
                <input
                  ref={answerRef}
                  aria-label="Your answer"
                  placeholder="Type your answer"
                  className={`${CONTROL_CLASSES} min-w-0 flex-1 py-1.5 text-xs`}
                />
                <button type="submit" className={BUTTON_CLASSES}>
                  Continue
                </button>
              </form>
            </section>
          )}

          {phase === "finished" && outcome && (
            <section
              data-testid="outcome-summary"
              aria-label="Workflow outcome"
              className="space-y-3 rounded-lg border border-slate-700 bg-slate-900 p-3"
            >
              <div>
                <h2 className="text-xs font-semibold capitalize text-white">
                  {outcome.status.replace(/-/g, " ")}
                </h2>
                <p className="mt-1 text-xs text-slate-300">{outcome.summary}</p>
              </div>
              {outcome.completed.length > 0 && (
                <p className="text-[11px] text-emerald-200">
                  Done: {outcome.completed.join(", ")}
                </p>
              )}
              {outcome.skipped.length > 0 && (
                <p className="text-[11px] text-slate-400">
                  Skipped: {outcome.skipped.join("; ")}
                </p>
              )}
              {outcome.denied.length > 0 && (
                <p className="text-[11px] text-rose-200">
                  Denied: {outcome.denied.join("; ")}
                </p>
              )}
              {currentWorkflowId && workflow.length > 0 && (
                <Link
                  data-testid="audit-link"
                  to={`/history?workflow_id=${encodeURIComponent(
                    currentWorkflowId
                  )}`}
                  onClick={closeIntentBar}
                  className="inline-flex text-xs font-medium text-sky-300 underline decoration-sky-500/40 underline-offset-2 outline-none hover:text-sky-200 focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  View audit trail
                </Link>
              )}
            </section>
          )}

          {phase === "finished" && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setUtterance("");
                  useAppStore.getState().setIntentPhase("idle");
                  useAppStore.getState().setIntentOutcome(null);
                }}
                className={BUTTON_CLASSES}
              >
                New intent
              </button>
              <button
                type="button"
                data-testid="close-button"
                onClick={closeIntentBar}
                className={BUTTON_CLASSES}
              >
                Close
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
