import { test, expect } from "@playwright/test";
import {
  login,
  openIntentBar,
  resetDatabase,
  runPlannedWorkflow,
  submitIntent,
} from "./helpers";

test.beforeEach(() => {
  resetDatabase();
});

test("analyst investigates a failed payment and opens its audit trail", async ({ page }) => {
  await login(page, "analyst");
  await page.getByTestId("nav-transactions").click();
  await page.getByTestId("filter-status").selectOption("failed");
  const failedRow = page.locator('[data-testid^="transaction-row-"]').first();
  await expect(failedRow).toBeVisible();
  await failedRow.click();
  await expect(page.getByTestId("transaction-drawer")).toBeVisible();
  await expect(page.getByTestId("drawer-root-cause")).toContainText("Evidence");

  await page.route("**/intent/parse", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.continue();
  });
  await submitIntent(page, "Find why this payment failed");
  await expect(page.getByTestId("intent-understanding")).toBeVisible();
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await runPlannedWorkflow(page);
  await expect(page.getByTestId("outcome-summary")).toBeVisible();
  await expect(page.getByTestId("filter-status")).toHaveValue("failed");
  await expect(page.getByTestId("transaction-drawer")).toBeVisible();
  await expect(page.getByTestId("drawer-root-cause")).toContainText("gateway");

  await page.getByTestId("audit-link").click();
  await expect(page.getByTestId("audit-history-page")).toBeVisible();
  await expect(page.getByTestId("audit-filter-workflow")).not.toHaveValue("");
  await expect(page.locator('[data-testid^="audit-row-"]').first()).toBeVisible();
});

test("viewer export is denied and recorded without downloading a CSV", async ({ page }) => {
  await login(page, "admin");
  await page.getByTestId("nav-reports").click();
  await expect(page.locator('[data-testid^="report-row-"]').first()).toBeVisible();
  await page.getByTestId("demo-user-switcher").selectOption("viewer");
  await expect(page.getByTestId("demo-user-switcher")).toHaveValue("viewer");
  await submitIntent(page, "Export last month's report");
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await expect(page.locator('[data-testid^="permission-details-"]').first()).toContainText(
    "export_report"
  );
  await expect(page.locator('[data-testid^="permission-details-"]').first()).toContainText(
    "admin"
  );

  const download = page.waitForEvent("download", { timeout: 1_500 }).catch(() => null);
  await page.getByTestId("run-button").click();
  await expect(page.getByTestId("outcome-summary")).toBeVisible();
  expect(await download).toBeNull();
  await page.getByTestId("audit-link").click();
  await expect(page.getByTestId("audit-history-page")).toBeVisible();
  const deniedExportRow = page
    .locator('[data-testid^="audit-row-"]')
    .filter({ hasText: "export_report" });
  await expect(deniedExportRow).toHaveCount(1);
  await expect(deniedExportRow).toContainText("denied");
});

test("switching from viewer to admin allows the same report export", async ({ page }) => {
  await login(page, "admin");
  await page.getByTestId("nav-reports").click();
  await expect(page.locator('[data-testid^="report-row-"]').first()).toBeVisible();
  await page.getByTestId("demo-user-switcher").selectOption("viewer");
  await expect(page.getByTestId("demo-user-switcher")).toHaveValue("viewer");
  await submitIntent(page, "Export last month's report");
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await expect(page.locator('[data-testid^="permission-details-"]').first()).toContainText(
    "export_report"
  );
  await page.getByTestId("cancel-button").click();
  await page.getByRole("button", { name: "New intent" }).click();
  await page.getByTestId("demo-user-switcher").selectOption("admin");
  await expect(page.getByTestId("demo-user-switcher")).toHaveValue("admin");
  await submitIntent(page, "Export last month's report");
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  const adminDownload = page.waitForEvent("download");
  await page.getByTestId("run-button").click();
  expect(await adminDownload).toBeTruthy();
  await expect(page.getByTestId("outcome-summary")).toContainText("success");
});

test("admin prepares and exports a report for last month", async ({ page }) => {
  await login(page, "admin");
  await page.getByTestId("nav-reports").click();
  await expect(page.locator('[data-testid^="report-row-"]').first()).toBeVisible();
  await submitIntent(page, "Prepare a report using last month's data");
  await expect(page.getByTestId("workflow-timeline")).toContainText("generate report");
  await expect(page.getByTestId("workflow-timeline")).toContainText("export report");

  const download = page.waitForEvent("download");
  await page.getByTestId("run-button").click();
  expect(await download).toBeTruthy();
  await expect(page.getByTestId("outcome-summary")).toContainText("success");
  await expect(page.locator('[data-testid^="report-row-"]')).toHaveCount(3);
});

test("clarifies a product comparison and resumes with a real comparison view", async ({ page }) => {
  await login(page, "analyst");
  await submitIntent(page, "Compare these three products");
  await expect(page.getByTestId("clarification-card")).toBeVisible();
  await expect(page.getByTestId("clarification-option")).toHaveCount(2);
  await page.getByLabel("Your answer").fill("Compare the top 3 rated products");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await runPlannedWorkflow(page);
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByTestId("comparison-view")).toBeVisible();
  await expect(page.getByTestId("comparison-table")).toBeVisible();
});

test("recovers from a forced API failure and audits failed attempts", async ({ page }) => {
  await login(page, "analyst");
  let failures = 2;
  await page.route("**/transactions*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.pathname === "/transactions" &&
      url.searchParams.get("status") === "failed" &&
      failures > 0
    ) {
      if (failures === 1) {
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      failures -= 1;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "UPSTREAM_DOWN", message: "Temporary test failure." }),
      });
      return;
    }
    await route.continue();
  });
  await page.route("**/intent/replan", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });

  await submitIntent(page, "Show failed transactions");
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await page.getByTestId("run-button").click();
  await expect(page.getByTestId("recovery-message")).toContainText("Retrying");
  await expect(page.getByTestId("recovery-message")).toContainText("Re-planning");
  await expect(page.getByTestId("outcome-summary")).toContainText("failed");
  await expect(page.getByTestId("transaction-drawer")).toHaveCount(0);
  await expect(page.getByTestId("filter-status")).toHaveValue("");

  await page.getByTestId("audit-link").click();
  await expect(page.getByTestId("audit-history-page")).toBeVisible();
  const failedActionRow = page
    .locator('[data-testid^="audit-row-"]')
    .filter({ hasText: "find_failed_transactions" });
  await expect(failedActionRow).toHaveCount(1);
  await expect(failedActionRow).toContainText("failed");
  await failedActionRow.locator("summary").click();
  await expect(failedActionRow.locator('[data-testid^="audit-recovery-"]'))
    .toContainText("abort");
});

test("fallback mode waits when auto-run is off and auto-runs the next plan when enabled", async ({
  page,
}) => {
  await login(page, "analyst");
  await submitIntent(page, "Show failed transactions");
  await expect(page.getByTestId("plan-source")).toHaveText("Fallback");
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("filter-status")).toHaveCount(0);
  await page.getByTestId("autorun-toggle").check();
  await page.getByTestId("cancel-button").click();
  await page.getByRole("button", { name: "New intent" }).click();

  await submitIntent(page, "Show failed transactions");
  await expect(page.getByTestId("outcome-summary")).toBeVisible();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByTestId("filter-status")).toHaveValue("failed");
});

test("cancel during a multi-step workflow skips remaining steps and records them", async ({
  page,
}) => {
  await login(page, "analyst");
  await submitIntent(page, "Compare the top 3 rated products");
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await page.getByTestId("run-button").click();
  await expect(page.getByTestId("step-status-step-2")).toContainText("running");
  await page.getByTestId("cancel-button").click();
  await expect(page.getByTestId("outcome-summary")).toContainText("cancelled");
  await expect(page.getByTestId("step-status-step-3")).toContainText("skipped");

  await page.getByTestId("audit-link").click();
  await expect(page.getByTestId("audit-history-page")).toBeVisible();
  await expect(
    page.locator('[data-testid^="audit-status-"]').filter({ hasText: "cancelled" }).first()
  ).toBeVisible();
  await expect(
    page.locator('[data-testid^="audit-status-"]').filter({ hasText: "skipped" }).first()
  ).toBeVisible();
});

test("empty failed-transaction results offer a wider date range", async ({ page }) => {
  await login(page, "analyst");
  const futureFrom = new Date(Date.now() + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const futureTo = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const widenedFrom = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  await submitIntent(
    page,
    `Show failed transactions from ${futureFrom} to ${futureTo}`
  );
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await runPlannedWorkflow(page);
  await expect(page.getByTestId("clarification-card")).toContainText(
    "widen the date range"
  );
  await expect(page.getByTestId("intent-error")).toHaveCount(0);

  await page.getByLabel("Your answer").fill(`Use ${widenedFrom} to ${today}`);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await runPlannedWorkflow(page);
  await expect(page.getByTestId("outcome-summary")).toBeVisible();
  await expect(page.getByTestId("intent-error")).toHaveCount(0);
  await expect(page.getByTestId("filter-date-from")).toHaveValue(widenedFrom);
});

test("keyboard-only workflow opens, runs, and closes with Escape", async ({ page }) => {
  await login(page, "analyst", true);
  await openIntentBar(page);
  await submitIntent(page, "Show failed transactions", true);
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("outcome-summary")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("intent-bar")).toHaveCount(0);
  await expect(page.getByTestId("filter-status")).toHaveValue("failed");
});
