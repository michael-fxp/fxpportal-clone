/**
 * Fills staging with made-up accounts and rows (plan 0081, Stage 5b), and separately fills the search copy from GHL through the existing read-only route. Staging only; dry run by default; prints counts only.
 *
 *   STAGING_SEED_PASSWORD=... pnpm staging:seed                 a dry run: says what it would write
 *   STAGING_SEED_PASSWORD=... pnpm staging:seed --yes           the accounts, the rows and the files. Safe to repeat
 *   STAGING_SEED_PASSWORD=... pnpm staging:seed --fill-search --yes   signs in as seed-admin, POST /api/search/seed, polls /api/search/status until the run is done
 *   --rehearse DIR  wrangler's local simulator in DIR; --base-url names the local Worker for --fill-search
 *
 * STAGING_SEED_PASSWORD is strong and random, and never committed or printed: seed-admin can read every real contact, and staging has no Cloudflare Access (Decision 17).
 * The invited seed account gets staging's default invite password, DEFAULT_INVITE_PASSWORD, read from the process environment: run it under
 * `dotenvx run -f .env.staging -- ...` (or export it). Without it the seed stops and names the setting.
 * If the fill fails: stop and report. Do not copy the search table by hand: `staging-check` fails on a contact from no seed run.
 */
import { defaultPassword } from "../src/server/default-password";
import { hashPassword } from "../src/server/password";
import { SEED_ACCOUNT_IDS, SEED_PASSWORD_MINIMUM, seedObjects, seedStatements } from "./lib/staging-seed-data";
import { flag, isEntry, option, runMain, stagingTarget } from "./lib/staging-target";
import type { Bucket, Target } from "./lib/staging-target";

const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";

export async function seed(target: Target, bucket: Bucket, options: { yes: boolean; password: string; log?: (line: string) => void }) {
  const log = options.log ?? ((line: string) => console.log(line));
  if (options.password.length < SEED_PASSWORD_MINIMUM) throw new Error(`Set STAGING_SEED_PASSWORD to at least ${SEED_PASSWORD_MINIMUM} random characters.`);
  const tables = (await target.query("portal", "SELECT name FROM sqlite_master WHERE type='table'") as { name: string }[]).map(row => row.name);
  const statements = seedStatements({ passwordHash: await hashPassword(options.password), defaultPasswordHash: await hashPassword(defaultPassword()), tables }), objects = seedObjects();
  log(`Seed: ${SEED_ACCOUNT_IDS.length} accounts, ${statements.length} statements, ${objects.length} files.${tables.includes("player_videos") ? "" : " Video tables are absent, so no video rows."}`);
  if (!options.yes) { log("Dry run: nothing changed. --yes writes it."); return { written: false, statements: statements.length }; }
  await target.execute("portal", statements.join("\n"));
  for (const object of objects) await bucket.put(object.key, object.bytes, object.contentType);
  log("Seeded.");
  return { written: true, statements: statements.length };
}

/** The bulk fill: only through the portal's own route, as seed-admin. Prints counts only. Any failure stops; nothing here copies data by another way. */
export async function fillSearch(baseUrl: string, password: string, options: { fetchImpl?: typeof fetch; log?: (line: string) => void; pollMs?: number; maxPolls?: number } = {}) {
  const fetchImpl = options.fetchImpl ?? fetch, log = options.log ?? ((line: string) => console.log(line));
  const login = await fetchImpl(`${baseUrl}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: baseUrl }, body: JSON.stringify({ email: "seed-admin@example.test", password }) });
  if (login.status !== 200) throw new Error(`Signing in as seed-admin answered ${login.status}. Stop and report; do not copy by hand.`);
  const cookie = login.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0];
  const started = await fetchImpl(`${baseUrl}/api/search/seed`, { method: "POST", headers: { origin: baseUrl, cookie } });
  if (!started.ok) throw new Error(`POST /api/search/seed answered ${started.status}. Stop and report; do not copy by hand.`);
  for (let poll = 0; poll < (options.maxPolls ?? 240); poll++) {
    await new Promise(done => setTimeout(done, options.pollMs ?? 5000));
    const status = await (await fetchImpl(`${baseUrl}/api/search/status`, { headers: { cookie } })).json().catch(() => null) as { run?: { status?: string; pages_done?: number; pagesDone?: number }; contacts?: number } | null;
    if (status?.run?.status === "failed") throw new Error("The search run failed. Stop and report; do not copy by hand.");
    if (status?.run?.status === "done") { log(`Search copy done: ${status.contacts ?? 0} contacts.`); return status.contacts ?? 0; }
  }
  throw new Error("The search run did not finish in time. Stop and report.");
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), password = process.env.STAGING_SEED_PASSWORD ?? "";
  if (flag(args, "--fill-search")) {
    stagingTarget(args); // The guard: a target other than staging stops here.
    if (!flag(args, "--yes")) { console.log("Dry run: --fill-search --yes signs in as seed-admin and starts the read-only search seed."); return 0; }
    await fillSearch(option(args, "--base-url") ?? STAGING_URL, password);
    return 0;
  }
  const { target, bucket, dispose } = stagingTarget(args);
  try { await seed(target, await bucket(), { yes: flag(args, "--yes"), password }); return 0; } finally { await dispose(); }
});
