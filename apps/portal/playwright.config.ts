import { defineConfig, devices } from "@playwright/test";
import "./e2e/support/accounts";

/**
 * Production tests for the onboarding form and the Closer flow (plan 0035). Run by hand only: they write PWTest submissions (Pending, never approved).
 * Credentials come from the git-ignored root .env. Traces and videos stay off so the sign-in step never records a password; failures keep a screenshot.
 * E2E_SCHEME=dark runs the same tests in dark mode. The mobile project is read-only (no submission, and no admin check of the submission).
 */
const scheme = process.env.E2E_SCHEME === "dark" ? "dark" : "light";

export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/artifacts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { outputFolder: "e2e/report", open: "never" }]],
  use: {
    baseURL: process.env.FUTXPERFORM_PORTAL_URL ?? "https://portal-production.futxperform1.workers.dev",
    colorScheme: scheme,
    screenshot: "only-on-failure",
    trace: "off",
    video: "off",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, colorScheme: scheme }, dependencies: ["setup"], testIgnore: /auth\.setup\.ts/ },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 667 }, colorScheme: scheme }, dependencies: ["setup"], testIgnore: [/auth\.setup\.ts/, /submit\.spec\.ts/, /admin\.spec\.ts/, /payments\.spec\.ts/, /approval\.spec\.ts/] },
  ],
});
