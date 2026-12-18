import { defineConfig, devices } from "@playwright/test";
import "./e2e/support/accounts";

/**
 * Production tests for the onboarding form and the Closer flow (plan 0035). Run by hand only: they write PWTest submissions (Pending, never approved).
 * Credentials come from the git-ignored root .env. Traces and videos stay off so the sign-in step never records a password; failures keep a screenshot.
 * E2E_SCHEME=dark runs the same tests in dark mode. The mobile project is read-only (no submission, and no admin check of the submission).
 * The `auth-visual` project is the signed-out screenshot spec (05-auth-visual.spec.ts): it needs no sign-in and runs only against a local server, see `pnpm e2e:auth-visual`.
 */
const scheme = process.env.E2E_SCHEME === "dark" ? "dark" : "light";

export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/artifacts",
  fullyParallel: false,
  workers: 2,
  retries: 0,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 15_000, toHaveScreenshot: { maxDiffPixelRatio: 0.003, scale: "device" } },
  reporter: [["list"], ["html", { outputFolder: "e2e/report", open: "never" }]],
  use: {
    baseURL: process.env.FUTXPERFORM_PORTAL_URL ?? "https://portal.futxperform.com",
    colorScheme: scheme,
    screenshot: "only-on-failure",
    trace: "off",
    video: "off",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, colorScheme: scheme }, dependencies: ["setup"], testIgnore: [/auth\.setup\.ts/, /auth-visual\.spec\.ts/] },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 667 }, colorScheme: scheme }, dependencies: ["setup"], testIgnore: [/auth\.setup\.ts/, /auth-visual\.spec\.ts/, /submit\.spec\.ts/, /admin\.spec\.ts/, /payments\.spec\.ts/, /approval\.spec\.ts/] },
    // Signed out, dark, 2x, against the local server only (the spec skips itself on any other host). The screenshots are in e2e/05-auth-visual.spec.ts-snapshots.
    { name: "auth-visual", testMatch: /auth-visual\.spec\.ts/, use: { ...devices["Desktop Chrome"], deviceScaleFactor: 2, colorScheme: "dark", baseURL: process.env.FUTXPERFORM_PORTAL_URL ?? "http://localhost:3100" } },
  ],
});
