import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = path.resolve(frontendDir, "..");
const backendDir = path.join(repoDir, "backend");
const python = path.join(backendDir, "venv", "Scripts", "python.exe");

const DEMO_USERS = {
  viewer: { email: "viewer@webintentos.dev", password: "demo123" },
  analyst: { email: "analyst@webintentos.dev", password: "demo123" },
  admin: { email: "admin@webintentos.dev", password: "demo123" },
} as const;

export type DemoRole = keyof typeof DEMO_USERS;

export function resetDatabase(): void {
  execFileSync(python, ["-m", "app.seed"], {
    cwd: backendDir,
    env: process.env,
    encoding: "utf8",
    stdio: "pipe",
  });
}

export async function login(
  page: Page,
  role: DemoRole,
  keyboardOnly = false
): Promise<void> {
  const credentials = DEMO_USERS[role];
  await page.goto("/login");

  if (keyboardOnly) {
    await page.getByTestId("login-email").focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(credentials.email);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Control+a");
    await page.keyboard.type(credentials.password);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
  } else {
    await page.getByTestId("login-email").fill(credentials.email);
    await page.getByTestId("login-password").fill(credentials.password);
    await page.getByTestId("login-submit").click();
  }

  await expect(page.getByTestId("nav-dashboard")).toBeVisible();
}

export async function openIntentBar(page: Page): Promise<void> {
  await page.keyboard.press("Control+k");
  await expect(page.getByTestId("intent-bar")).toBeVisible();
}

export async function submitIntent(
  page: Page,
  utterance: string,
  keyboardOnly = false
): Promise<void> {
  if (!(await page.getByTestId("intent-bar").isVisible().catch(() => false))) {
    await openIntentBar(page);
  }
  const input = page.getByTestId("intent-input");
  if (keyboardOnly) {
    await input.focus();
    await page.keyboard.type(utterance);
    await page.keyboard.press("Enter");
  } else {
    await input.fill(utterance);
    await input.press("Enter");
  }
}

export async function runPlannedWorkflow(page: Page): Promise<void> {
  await expect(page.getByTestId("workflow-timeline")).toBeVisible();
  await page.getByTestId("run-button").click();
}
