/**
 * The staging data check (plan 0081). Read-only, counts only, and the exit code decides: real contacts belong only in the search copy, read through the allowed path.
 *
 *   pnpm staging:check                  the full check, signed in as seed-admin (STAGING_SEED_PASSWORD in the process environment)
 *   pnpm staging:check --before-fill    the seed is in, the search copy is still empty
 *   pnpm staging:check --expect-empty   straight after the wipe
 *   --rehearse DIR                      wrangler's local simulator in DIR; --base-url names the local Worker to ask
 *
 * It cannot prove a value is not real, only that it came through the allowed paths. It reads the search copy as counts and run IDs only, never names or emails.
 */
import { evaluateStaging, wipeableTables } from "../src/lib/staging-data";
import type { CheckMode, StagingSnapshot } from "../src/lib/staging-data";
import { SEED_OBJECT_KEYS } from "./lib/staging-seed-data";
import { countRows, flag, isEntry, option, runMain, stagingTarget } from "./lib/staging-target";
import type { Bucket, Target } from "./lib/staging-target";

const STAGING_URL = "https://portal-staging.futxperform1.workers.dev";
export type PortalAnswers = NonNullable<StagingSnapshot["http"]>;

const values = (rows: Record<string, unknown>[], column = "v") => rows.map(row => row[column] as string | null);
const exists = (tables: string[], name: string) => tables.includes(name);

/** Reads everything the rule looks at. Tables staging may not have (a build without plan 0076) are skipped. */
export async function snapshot(target: Target, bucket: Bucket, http?: () => Promise<PortalAnswers>): Promise<StagingSnapshot> {
  const tables = wipeableTables((await target.query("portal", "SELECT name FROM sqlite_master WHERE type='table'") as { name: string }[]).map(row => row.name));
  const one = async (sql: string) => Number((await target.query("portal", sql))[0]?.n ?? 0);
  const column = async (table: string, name: string, list: { table: string; values: (string | null)[] }[]) => { if (exists(tables, table)) list.push({ table, values: values(await target.query("portal", `SELECT ${name} v FROM ${table}`)) }); };
  const emails: StagingSnapshot["emails"] = [], contactIds: StagingSnapshot["contactIds"] = [];
  await column("account", "email", emails);
  await column("onboarding_submissions", "player_email", emails);
  await column("onboarding_submissions", "guardian_email", emails);
  await column("guardian_contacts", "email", emails);
  if (exists(tables, "invitations")) emails.push({ table: "invitations", values: values(await target.query("portal", "SELECT a.email v FROM invitations i LEFT JOIN account a ON a.id=i.user_id")) });
  await column("onboarding_submissions", "ghl_contact_id", contactIds);
  await column("onboarding_decisions", "ghl_contact_id", contactIds);
  await column("payments", "ghl_contact_id", contactIds);
  await column("player_cvs", "contact_id", contactIds);
  await column("player_videos", "ghl_contact_id", contactIds);
  // Plan 0083 PR A step 5: the staging data rules stay (owner decision 3 not made), so Players rows on staging may only carry made-up ids.
  await column("player_contacts", "contact_id", contactIds);
  const rowKeys = [...new Set([...(exists(tables, "onboarding_submissions") ? (await target.query("portal", "SELECT files_json v FROM onboarding_submissions")).flatMap(row => { try { return (JSON.parse(String(row.v)) as { key?: string }[]).map(item => String(item.key)); } catch { return []; } }) : []), ...(exists(tables, "player_cvs") ? values(await target.query("portal", "SELECT file_key v FROM player_cvs WHERE file_key IS NOT NULL")).map(String) : [])])];
  const engineOne = async (sql: string) => Number((await target.query("engine", sql))[0]?.n ?? 0);
  const latest = (await target.query("engine", "SELECT status FROM search_index_runs ORDER BY started_at DESC LIMIT 1"))[0] as { status?: string } | undefined;
  return {
    tableCounts: await countRows(target, "portal", tables),
    emails, contactIds,
    legacyCredentials: await one("SELECT count(*) n FROM legacy_credentials"),
    passwordHashes: await one("SELECT count(*) n FROM account WHERE password_hash IS NOT NULL"),
    // `credential` comes with migration 0023 at the deploy, so it is missing straight after the wipe (--expect-empty): no table means no rows.
    backfillCredentials: exists(tables, "credential") ? await one("SELECT count(*) n FROM credential WHERE id LIKE 'backfill:%'") : 0,
    credentialsOffDomain: exists(tables, "credential") ? await one("SELECT count(*) n FROM credential c LEFT JOIN account a ON a.id=c.userId WHERE a.email IS NULL OR lower(a.email) NOT LIKE '%@example.test'") : 0,
    objectKeys: await bucket.keys(),
    allowedObjectKeys: [...SEED_OBJECT_KEYS, ...rowKeys],
    engine: {
      contacts: await engineOne("SELECT count(*) n FROM search_contact"), runs: await engineOne("SELECT count(*) n FROM search_index_runs"), latestRunDone: latest?.status === "done",
      contactsFromNoSeedRun: await engineOne(`SELECT count(*) n FROM search_contact c WHERE NOT EXISTS (SELECT 1 FROM search_index_runs r WHERE r.id=c.run_id AND r."trigger"='seed')`),
    },
    http: http ? await http() : undefined,
  };
}

/** Signs in as seed-admin and asks what the database cannot answer: whether the search engine (and so GHL) answers, and its latest run. Prints nothing of what it reads. */
export function portalAnswers(baseUrl: string, password: string, fetchImpl: typeof fetch = fetch) {
  return async (): Promise<PortalAnswers> => {
    const login = await fetchImpl(`${baseUrl}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: baseUrl }, body: JSON.stringify({ email: "seed-admin@example.test", password }) });
    if (login.status !== 200) return { searchStatus: login.status, searchDone: false, searchContacts: 0 };
    const cookie = login.headers.getSetCookie().find(line => line.includes("session_token="))!.split(";")[0], headers = { cookie };
    // Plan 0083 PR B: GET /api/players reads D1 and no longer proves that GHL answers; the search engine's status does, since its run reads GHL.
    const answer = await fetchImpl(`${baseUrl}/api/search/status`, { headers });
    const status = await answer.json().catch(() => null) as { run?: { status?: string }; contacts?: number } | null;
    return { searchStatus: answer.status, searchDone: status?.run?.status === "done", searchContacts: status?.contacts ?? 0 };
  };
}

export const modeOf = (args: string[]): CheckMode => flag(args, "--expect-empty") ? "expect-empty" : flag(args, "--before-fill") ? "before-fill" : "full";

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), mode = modeOf(args), { target, bucket, dispose } = stagingTarget(args);
  try {
    const password = process.env.STAGING_SEED_PASSWORD ?? "";
    if (mode === "full" && !password) throw new Error("Set STAGING_SEED_PASSWORD: the check signs in as seed-admin.");
    const read = await snapshot(target, await bucket(), mode === "full" ? portalAnswers(option(args, "--base-url") ?? STAGING_URL, password) : undefined);
    const problems = evaluateStaging(read, mode);
    console.log(`Accounts: ${read.tableCounts.account ?? 0}. Search contacts: ${read.engine.contacts}, runs: ${read.engine.runs}. Objects: ${read.objectKeys.length}.`);
    for (const problem of problems) console.log(`FAIL ${problem}`);
    console.log(problems.length ? `Check failed: ${problems.length} problems. Stop: no fill, no QA, no dashboard connection.` : `Check passed (${mode}).`);
    return problems.length ? 1 : 0;
  } finally { await dispose(); }
});
