import { defineConfig } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(frontendDir, "..");
const backendDir = path.join(repoDir, "backend");
const python = path.join(backendDir, "venv", "Scripts", "python.exe");
const hasLlmKey = Boolean(process.env.LLM_API_KEY);

const webServers = [
  {
    command: `"${python}" -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
    cwd: backendDir,
    env: { ...process.env, LLM_MODE: "fallback" },
    url: "http://127.0.0.1:8000/health",
    reuseExistingServer: true,
    timeout: 120_000,
  },
  ...(hasLlmKey
    ? [
        {
          command: `"${python}" -m uvicorn app.main:app --host 127.0.0.1 --port 8001`,
          cwd: backendDir,
          env: { ...process.env, LLM_MODE: "llm" },
          url: "http://127.0.0.1:8001/health",
          reuseExistingServer: true,
          timeout: 120_000,
        },
      ]
    : []),
  {
    command: "npm run dev -- --host 127.0.0.1 --port 5173",
    cwd: frontendDir,
    env: {
      ...process.env,
      VITE_API_URL: "http://127.0.0.1:8000",
    },
    url: "http://127.0.0.1:5173",
    reuseExistingServer: true,
    timeout: 120_000,
  },
];

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  outputDir: "test-results",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: "http://127.0.0.1:5173",
    browserName: "chromium",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: webServers,
});
