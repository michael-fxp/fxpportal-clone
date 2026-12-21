/**
 * Release smoke check (issue #349). Run it after each release; paste its Markdown into the release notes.
 *
 *   pnpm --filter @fxp/portal release:smoke --env staging|production [--version 0.89.0] [--no-cron] [--base-url URL]
 *
 * Checks: /api/health (ready, environment, version, appUrl), the sign-in page (200), the Airwallex webhook without a signature (401; 503 means the secret is missing).
 * With AIRWALLEX_WEBHOOK_SECRET in the process environment (run it through `dotenvx run -f .env.<env> --`), it also sends one signed `smoke.check` event with a new id
 * `smoke_<time>` and `x-timestamp` = now in milliseconds, and expects 200 with `ignored: true` (a `duplicate` answer fails). It touches no deposit, conversion, task or Zoho.
 * The secret is never printed. Production only: the latest cron runs from D1 (search engine index runs, contact sync runs; `wrangler d1 execute --remote`, read-only;
 * `--no-cron` skips them) and the 15-minute payment-jobs run as a printed step by hand. Staging has no crons: it prints "skipped".
 * Staff login and the test payment stay manual. Exit code 1 on any FAIL.
 */
import pkg from "../package.json";
import { PORTAL_ADDRESS, cronCheck, healthUrl, cronSkipped, exitCode, healthChecks, pageCheck, parseHealth, paymentJobsStep, releaseEnvOf, renderReport, runAt, signedSmokeRequest, signedWebhookCheck, unsignedWebhookCheck } from "../src/lib/release-checks";
import type { Check, CronRun, ReleaseEnv, Section } from "../src/lib/release-checks";
import { isEntry, runMain } from "./lib/staging-target";
import { accessHeaders, d1Rows, optionOf, releaseDatabases, request, wranglerRunner } from "./lib/release-target";
import type { ReleaseDatabase, Runner } from "./lib/release-target";

export type SmokeDeps = {
  fetch: typeof fetch;
  /** Wrangler, for the production cron runs. Absent (`--no-cron`): the cron checks are left out. */
  run?: Runner;
  now: () => number;
  version: string;
  baseUrl?: string;
  headers?: Record<string, string>;
  /** AIRWALLEX_WEBHOOK_SECRET, only from the process environment. Absent: the signed event is skipped. */
  webhookSecret?: string;
};

export const defaultDeps = (args: readonly string[], source: Record<string, string | undefined> = process.env): SmokeDeps => ({
  fetch,
  run: args.includes("--no-cron") || releaseEnvOf(args) === "staging" ? undefined : wranglerRunner(),
  now: () => Date.now(),
  version: optionOf(args, "--version")?.replace(/^v/, "").replace(/-staging$/, "") ?? pkg.version,
  baseUrl: optionOf(args, "--base-url"),
  headers: accessHeaders(source),
  webhookSecret: source.AIRWALLEX_WEBHOOK_SECRET?.trim() || undefined,
});

async function latestRun(run: Runner, target: ReleaseDatabase, env: ReleaseEnv, sql: string): Promise<CronRun | undefined> {
  const rows = await d1Rows(run, target, env, sql);
  if (!rows) return undefined;
  const at = rows[0] ? runAt(rows[0].at) : null;
  return rows[0] && at !== null ? { at, status: String(rows[0].status ?? "") } : null;
}

/** The whole smoke check as Markdown, and the exit code. */
export async function smoke(env: ReleaseEnv, deps: SmokeDeps): Promise<{ markdown: string; code: number }> {
  const base = (deps.baseUrl ?? PORTAL_ADDRESS[env]).replace(/\/+$/, ""), headers = deps.headers ?? {};
  const health = await request(deps.fetch, healthUrl(base, deps.now()), { headers });
  const portal: Check[] = [...healthChecks(env, health.status, health.status === null ? null : parseHealth(health.text), deps.version, "smoke"), pageCheck("sign-in page", (await request(deps.fetch, `${base}/login`, { headers })).status)];
  const unsigned = await request(deps.fetch, `${base}/api/webhooks/airwallex`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: "{}" });
  const webhook: Check[] = [unsignedWebhookCheck(unsigned.status)];
  if (deps.webhookSecret) {
    const signed = await signedSmokeRequest(base, deps.webhookSecret, deps.now()), answer = await request(deps.fetch, signed.url, { ...signed.init, headers: { ...headers, ...signed.init.headers } });
    webhook.push({ ...signedWebhookCheck(answer.status, answer.text), name: `signed smoke.check event ${signed.eventId}` });
  }
  const sections: Section[] = [
    { heading: "Portal", checks: portal, note: `${base}, expected version ${deps.version}.` },
    { heading: "Airwallex webhook", checks: webhook, note: deps.webhookSecret ? undefined : "Signed event skipped: AIRWALLEX_WEBHOOK_SECRET is not in the process environment (run through `dotenvx run -f .env.<env> --`)." },
  ];
  if (env === "staging") sections.push({ heading: "Cron runs", checks: [...cronSkipped(), paymentJobsStep(env)] });
  else if (deps.run) {
    const databases = releaseDatabases(env), now = deps.now();
    const engine = await latestRun(deps.run, databases.engine, env, `SELECT started_at at, status FROM search_index_runs WHERE "trigger"='cron' ORDER BY started_at DESC LIMIT 1`);
    const contacts = await latestRun(deps.run, databases.portal, env, `SELECT finished_at at, status FROM ghl_sync_runs WHERE "trigger"='cron' ORDER BY finished_at DESC LIMIT 1`);
    sections.push({ heading: "Cron runs", checks: [cronCheck("engine", engine, now), cronCheck("contactSync", contacts, now), paymentJobsStep(env)], note: "From D1 run records. The 15-minute contact sync (minutes 7, 22, 37 and 52) is also confirmed in the 48-hour watch." });
  }
  return { markdown: renderReport(`Release smoke check: ${env}, v${deps.version}`, sections), code: exitCode(sections) };
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), env = releaseEnvOf(args);
  const { markdown, code } = await smoke(env, defaultDeps(args));
  console.log(markdown);
  return code;
});
