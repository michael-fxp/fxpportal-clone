/**
 * The first funds reviewer (plan 0108, review item 1). Only a funds reviewer can grant the permission in the portal, and nobody can grant it to themselves, so the first one is set here:
 *
 *   pnpm --filter @fxp/portal funds-reviewer:bootstrap --email head.of.ops@example.com --env staging      (or --env production, or --env local)
 *
 * It sets the flag on that active admin only while no active funds reviewer exists (one conditional statement), then prints whether it did. Locally,
 * `payments:seed --reviewer <email>` does the same for QA. Needs wrangler signed in to the Cloudflare account for staging and production.
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { bootstrapFundsReviewerSql } from "../src/server/payment-flow-seed";

const { values } = parseArgs({ options: { email: { type: "string" }, env: { type: "string" } } });
const email = values.email?.trim().toLowerCase() ?? "", env = values.env ?? "";
if (!/^[^\s'"@]+@[^\s'"@]+$/.test(email)) throw new Error("--email takes the admin's email address.");
const DATABASES: Record<string, string[]> = {
  local: ["portal-db-local", "--local"], staging: ["portal-db-staging", "--remote", "--env", "staging"], production: ["portal-db-production", "--remote", "--env", "production"],
};
if (!DATABASES[env]) throw new Error("--env takes local, staging or production.");
const [name, ...target] = DATABASES[env];
const d1 = (sql: string) => JSON.parse(execFileSync(resolve(process.cwd(), "node_modules/.bin/wrangler"), ["d1", "execute", name, ...target, "--json", "--command", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })) as { results?: Record<string, unknown>[] }[];
d1(bootstrapFundsReviewerSql(email));
const rows = d1("SELECT email FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").flatMap(result => result.results ?? []);
if (rows.some(row => String(row.email).toLowerCase() === email)) console.log(`${email} is a funds reviewer on ${env}.`);
else { console.error(`Not changed: ${rows.length ? "a funds reviewer already exists; ask them to grant it on the user page" : "no active admin with that email"}.`); process.exitCode = 1; }
