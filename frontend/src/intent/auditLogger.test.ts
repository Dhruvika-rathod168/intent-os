import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import type { AuditLogCreate } from "../api/client";
import {
  getQueuedAuditRowCount,
  runAuditedWorkflow,
} from "./auditLogger";
import {
  WorkflowEventEmitter,
  type WorkflowStep,
} from "./executor";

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
    reason: status === "denied" ? "Role lacks required permission." : "Allowed.",
    requiredPermission: status === "denied" ? "export_report" : null,
    allowedRoles: status === "denied" ? ["admin"] : undefined,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  appStore.setState({ currentRoute: "/" });
  useAuthStore.setState({
    token: "audit-test-token",
    user: {
      id: 8,
      name: "Audit User",
      email: "audit@example.com",
      role: "admin",
      permissions: ["export_report"],
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("workflow audit logger", () => {
  it("writes planner-denied steps and a workflow summary in one batch", async () => {
    const batches: AuditLogCreate[][] = [];
    const workflow = [
      step("export_report", {}, "denied"),
      step("navigate_to", { path: "/transactions" }),
    ];
    await runAuditedWorkflow(
      workflow,
      {
        sessionId: "session-a",
        workflowId: "workflow-a",
        utterance: "Export and open transactions",
        userId: 8,
        sendBatch: async (rows) => {
          batches.push(rows);
        },
      },
      { stepDelayMs: 0, store: appStore }
    );

    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(3);
    const deniedRow = batches[0].find(
      (row) => row.row_type === "step" && row.status === "denied"
    );
    expect(deniedRow).toMatchObject({
      step_id: "step-export_report",
      permission_result: {
        result: "denied",
        reason: "Role lacks required permission.",
      },
      verification_result: "not_run",
    });
    expect(batches[0].find((row) => row.row_type === "workflow_summary")).toMatchObject({
      workflow_outcome: "partial",
      total_steps: 2,
    });
  });

  it("retains a failed upload and retries queued rows on the next workflow", async () => {
    const onError = vi.fn();
    const failedUpload = vi.fn(async () => {
      throw new Error("Audit service unavailable.");
    });
    await runAuditedWorkflow(
      [step("navigate_to", { path: "/transactions" })],
      {
        sessionId: "session-b",
        workflowId: "workflow-b1",
        utterance: "Open transactions",
        userId: 9,
        sendBatch: failedUpload,
        onError,
      },
      { stepDelayMs: 0, store: appStore }
    );

    expect(onError).toHaveBeenCalledOnce();
    expect(getQueuedAuditRowCount(9)).toBe(2);

    const retriedBatches: number[] = [];
    await runAuditedWorkflow(
      [step("navigate_to", { path: "/products" })],
      {
        sessionId: "session-b",
        workflowId: "workflow-b2",
        utterance: "Open products",
        userId: 9,
        sendBatch: async (rows) => {
          retriedBatches.push(rows.length);
        },
      },
      { stepDelayMs: 0, store: appStore }
    );

    expect(retriedBatches).toEqual([4]);
    expect(getQueuedAuditRowCount(9)).toBe(0);
  });

  it("audits the in-flight cancelled step separately from unstarted skipped steps", async () => {
    const batches: AuditLogCreate[][] = [];
    const controller = new AbortController();
    const eventEmitter = new WorkflowEventEmitter();
    eventEmitter.on("step_succeeded", () => controller.abort());

    await runAuditedWorkflow(
      [
        step("navigate_to", { path: "/transactions" }),
        {
          ...step("navigate_to", { path: "/products" }),
          stepId: "step-open-products",
        },
      ],
      {
        sessionId: "session-cancel",
        workflowId: "workflow-cancel",
        utterance: "Open transactions and products",
        userId: 10,
        sendBatch: async (rows) => {
          batches.push(rows);
        },
      },
      {
        stepDelayMs: 0,
        signal: controller.signal,
        eventEmitter,
        store: appStore,
      }
    );

    const stepRows = batches[0].filter((row) => row.row_type === "step");
    expect(stepRows.map((row) => row.status)).toEqual(["success", "skipped"]);
    expect(batches[0].find((row) => row.row_type === "workflow_summary")?.status)
      .toBe("cancelled");
  });
});
