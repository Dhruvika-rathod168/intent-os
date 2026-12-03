import { test, expect } from "@playwright/test";
import { login, resetDatabase, submitIntent } from "./helpers";

test.describe("optional live LLM path", () => {
  test.skip(!process.env.LLM_API_KEY, "Requires LLM_API_KEY and the optional LLM backend.");

  test.beforeEach(() => {
    resetDatabase();
  });

  test("uses the live LLM parser when an API key is configured", async ({ page }) => {
    await login(page, "analyst");
    await page.getByTestId("nav-transactions").click();
    await page.getByTestId("filter-status").selectOption("failed");
    await page.locator('[data-testid^="transaction-row-"]').first().click();
    await expect(page.getByTestId("transaction-drawer")).toBeVisible();

    await page.route("**/intent/parse", async (route) => {
      const headers = route.request().headers();
      const response = await fetch("http://127.0.0.1:8001/intent/parse", {
        method: "POST",
        headers: {
          authorization: headers.authorization ?? "",
          "content-type": "application/json",
        },
        body: route.request().postData() ?? undefined,
      });
      await route.fulfill({
        status: response.status,
        contentType: "application/json",
        body: await response.text(),
      });
    });

    await submitIntent(page, "Find why this payment failed");
    await expect(page.getByTestId("plan-source")).toHaveText("AI");
    await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  });
});
