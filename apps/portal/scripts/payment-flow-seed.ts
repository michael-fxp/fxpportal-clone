/**
 * Local QA only (plan 0108): turns the new payment flow on in the LOCAL database, stores PLACEHOLDER bank details and FX rates, and makes one player per payment state, each with a
 * password so a person or a Playwright demo can sign in. Always `--local`: it cannot reach staging or production, GHL or mail. Addresses are pay-<state>@example.test.
 *
 *   pnpm --filter @fxp/portal payments:seed                                  settings and every state, a new random password (printed)
 *   pnpm --filter @fxp/portal payments:seed --state proof_uploaded           one state (repeat --state for more)
 *   pnpm --filter @fxp/portal payments:seed --reviewer admin@example.test    also make that admin a funds reviewer
 *   pnpm --filter @fxp/portal payments:seed --closer closer@example.test     that account is the closer of every seeded player (gets the closer flag)
 *   pnpm --filter @fxp/portal payments:seed --password some-local-password
 *   pnpm --filter @fxp/portal payments:seed --clear                          remove the seeded players and report rows (settings stay)
 *
 * Every seeded player has a portal-only contact, so Steps 1 to 5 open from Proof uploaded. The run also adds card requests for the monthly report (seed-report-1 to 5).
 * Then call the scheduled jobs once to see the reminders and flags: curl -X POST -H "x-fxp-cron: <SYNC_CRON_SECRET>" http://localhost:3000/api/payment-flow/cron
 *
 * Run `pnpm --filter @fxp/portal db:migrate:local` first. The SQL is in src/server/payment-flow-seed.ts, tested in tests/payment-flow-seed.test.ts.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { SEED_STATES, clearSeedPlayerSql, clearSeedReportSql, seedEmail, seedPlayerSql, seedLetterSql, seedReportSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { hashPassword } from "../src/server/password";

const { values } = parseArgs({ options: { state: { type: "string", multiple: true }, reviewer: { type: "string" }, closer: { type: "string" }, password: { type: "string" }, clear: { type: "boolean" } } });
const d1 = (sql: string) => execFileSync(resolve(process.cwd(), "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const unknown = (values.state ?? []).find(state => !(SEED_STATES as readonly string[]).includes(state));
if (unknown) throw new Error(`Unknown state: ${unknown}. Use one of: ${SEED_STATES.join(", ")}.`);
const states = (values.state?.length ? values.state : SEED_STATES) as readonly SeedState[];
for (const option of ["reviewer", "closer"] as const) if (values[option] && !/^[^\s'"@]+@[^\s'"@]+$/.test(values[option]!)) throw new Error(`--${option} takes an email address.`);

if (values.clear) {
  for (const state of states) d1(clearSeedPlayerSql(state));
  d1(clearSeedReportSql());
  console.log(`Removed ${states.length} seeded payment player(s) from the local database.`);
} else {
  const now = new Date(), password = values.password ?? randomBytes(12).toString("base64url");
  const offerExpiresOn = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
  d1(seedSettingsSql(now.toISOString(), values.reviewer));
  const hash = await hashPassword(password);
  for (const state of states) d1(seedPlayerSql(state, { passwordHash: hash, now: now.toISOString(), offerExpiresOn, closerEmail: values.closer }));
  d1(seedReportSql(now.toISOString()));
  // Issue #152: placeholder case studies and the letter fields on the Awaiting payment players (the personalised Acceptance Letter).
  d1(seedLetterSql(now.toISOString()));
  console.log(`New payment flow on, placeholder bank details stored (local only).${values.reviewer ? ` ${values.reviewer} is a funds reviewer.` : ""}`);
  for (const state of states) console.log(`  ${state.padEnd(24)} ${seedEmail(state).padEnd(42)} /approvals/${seedSubmissionId(state)}`);
  console.log("Monthly report: /approvals/report (5 seeded card requests this month).");
  console.log(`Password for every seeded player: ${password}`);
}
