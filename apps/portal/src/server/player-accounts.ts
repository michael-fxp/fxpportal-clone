import { z } from "zod";
import { mailAllowed } from "@/lib/mail-guard";
import { issueInvitation } from "./player-invite";
import type { InviteDeps, InviteResult } from "./player-invite";

/**
 * Player import creates portal accounts (plan 0097, issue #94; issue #486). A contact the import adds gets a password-less `invited` player account, the shape plan 0067's
 * approval makes (no password, no hash, `must_change_password=0`), linked in `player_account_contacts`. The import sends no email (issue #486): only the admin's Send invites
 * action emails the plan 0067 invite link; the player sets their own password at /accept-invite. No default password exists anywhere. Existing accounts are never touched.
 * Logs carry event names and counts only.
 */
export const INVITE_BATCH = 25;
/**
 * The actor of the accounts the GHL contact sync creates (issue #526). Not an account: `player_account_contacts.created_by` records it as is, and the `audit_events` row is
 * left out because that table needs an actor account (as migration 0105 notes for the sync's status rows); the sync logs the counts instead.
 */
export const SYNC_ACTOR = "sync";
export const SKIP_REASONS = ["no_email", "invalid_email", "shared_email", "has_account", "guard"] as const;
export type SkipReason = typeof SKIP_REASONS[number];
export type SkipCounts = Record<SkipReason, number>;
export type AccountPlan = { create: { id: string; contact: string; email: string; name: string }[]; skipped: SkipCounts };
/** What account creation needs: no mailer, so nothing that only creates accounts can send an email (issue #486). */
export type AccountDeps = Pick<InviteDeps, "database" | "environment" | "testRecipients">;
export type InviteRun = { sent: number; notSent: number; refused: number; failed: number; notConfigured: number; remaining: number };

const validEmail = z.string().email();
const emptySkips = (): SkipCounts => ({ no_email: 0, invalid_email: 0, shared_email: 0, has_account: 0, guard: 0 });

/** An email problem that keeps a contact from an account (decision 4): none, not valid, or used by more than one player contact. */
export type EmailProblem = Extract<SkipReason, "no_email" | "invalid_email" | "shared_email">;
/** How many player contacts use each (trimmed, lower-case) email. `planAccounts` and the readiness panel (#505) count over every player contact. */
export function emailUses(contacts: readonly { email: string }[]): Map<string, number> {
  const uses = new Map<string, number>();
  for (const row of contacts) { const email = row.email.trim().toLowerCase(); if (email) uses.set(email, (uses.get(email) ?? 0) + 1); }
  return uses;
}
/** THE email rule of `planAccounts` (issue #505 reuses it, so the readiness counts and Create accounts cannot disagree). Null: the email is usable. */
export function emailProblem(raw: string, uses: ReadonlyMap<string, number>): EmailProblem | null {
  const email = raw.trim().toLowerCase();
  return !email ? "no_email" : !validEmail.safeParse(email).success ? "invalid_email" : (uses.get(email) ?? 0) > 1 ? "shared_email" : null;
}

/**
 * Which player contacts qualify for an account (decision 4): a valid email used by no other player contact, no account of any role or status with that email, no login linked
 * to the contact. Every player status qualifies, Paused included (issue #486). Outside production and local (decision 6) only an address the mail guard allows. `contactIds` limits it to those contacts (an import's added
 * rows); without it every player contact is considered (the admin backfill). Reads only.
 */
export async function planAccounts(database: D1Database, deps: Pick<InviteDeps, "environment" | "testRecipients">, contactIds?: readonly string[]): Promise<AccountPlan> {
  const [contacts, accounts, links] = await Promise.all([
    database.prepare("SELECT contact_id, first_name, last_name, email FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; first_name: string; last_name: string; email: string }>(),
    database.prepare("SELECT lower(email) AS email FROM account").all<{ email: string }>(),
    database.prepare("SELECT contact_id FROM player_account_contacts").all<{ contact_id: string }>(),
  ]);
  const uses = emailUses(contacts.results);
  const taken = new Set(accounts.results.map(row => row.email)), linked = new Set(links.results.map(row => row.contact_id));
  const wanted = contactIds ? new Set(contactIds) : undefined, guarded = deps.environment !== "production" && deps.environment !== "local";
  const plan: AccountPlan = { create: [], skipped: emptySkips() };
  for (const row of contacts.results) {
    if (wanted && !wanted.has(row.contact_id)) continue;
    const email = row.email.trim().toLowerCase();
    const reason: SkipReason | null = emailProblem(row.email, uses)
      ?? (taken.has(email) || linked.has(row.contact_id) ? "has_account"
      : guarded && !mailAllowed(deps.environment, deps.testRecipients, email) ? "guard" : null);
    if (reason) { plan.skipped[reason] += 1; continue; }
    const name = [row.first_name, row.last_name].map(part => part.trim()).filter(Boolean).join(" ") || email.split("@")[0];
    plan.create.push({ id: crypto.randomUUID(), contact: row.contact_id, email, name });
  }
  return plan;
}

/**
 * The statements that create the planned accounts, set-based over one bound JSON list: (1) the `invited` account, only where no account has the email and no login is linked
 * to the contact (so a rerun or a race creates nothing twice); (2) the contact link for the accounts just made; (3) the registration with this contact and email, so a later
 * 0067 approval sees it handled and mails nothing twice; (4) one audit row with counts and contact ids, no emails (left out for the sync, `SYNC_ACTOR`). Statement 1 returns the ids created.
 */
export function accountStatements(database: D1Database, plan: AccountPlan, actor: { id: string }): D1PreparedStatement[] {
  const json = JSON.stringify(plan.create), field = (name: string) => `json_extract(j.value, '$.${name}')`;
  const statements = [
    database.prepare(`INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password)
      SELECT ${field("id")}, ${field("name")}, ${field("email")}, 0, 'player', 'invited', 1, 0 FROM json_each(?1) AS j
      WHERE NOT EXISTS (SELECT 1 FROM account a WHERE a.email = ${field("email")} COLLATE NOCASE)
        AND NOT EXISTS (SELECT 1 FROM player_account_contacts p WHERE p.contact_id = ${field("contact")}) RETURNING id`).bind(json),
    database.prepare(`INSERT INTO player_account_contacts (account_id, contact_id, created_by) SELECT ${field("id")}, ${field("contact")}, ?2 FROM json_each(?1) AS j
      WHERE EXISTS (SELECT 1 FROM account a WHERE a.id = ${field("id")}) ON CONFLICT DO NOTHING`).bind(json, actor.id),
    database.prepare(`UPDATE onboarding_submissions SET player_account_id = ${field("id")} FROM json_each(?1) AS j
      WHERE onboarding_submissions.player_account_id IS NULL AND onboarding_submissions.ghl_contact_id = ${field("contact")} AND lower(onboarding_submissions.player_email) = ${field("email")}
        AND EXISTS (SELECT 1 FROM account a WHERE a.id = ${field("id")})`).bind(json),
    database.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json)
      SELECT ?3, ?2, 'players.accounts_created', ?2, json_object('created', count(*), 'contactIds', json_group_array(p.contact_id), 'skipped', json(?4))
      FROM player_account_contacts p WHERE p.account_id IN (SELECT ${field("id")} FROM json_each(?1) AS j) HAVING count(*) > 0`).bind(json, actor.id, crypto.randomUUID(), JSON.stringify(plan.skipped)),
  ];
  return actor.id === SYNC_ACTOR ? statements.slice(0, 3) : statements;
}

/** Plans and creates the accounts in one batch after the import committed. Idempotent: a rerun finds every account and creates none. */
export async function createAccounts(database: D1Database, deps: Pick<InviteDeps, "environment" | "testRecipients">, actor: { id: string }, contactIds?: readonly string[]) {
  const plan = await planAccounts(database, deps, contactIds);
  if (!plan.create.length) return { created: 0, skipped: plan.skipped };
  const [inserted] = await database.batch(accountStatements(database, plan, actor));
  const created = (inserted.results as unknown[]).length;
  console.error(JSON.stringify({ event: "player_accounts_created", count: created }));
  return { created, skipped: plan.skipped };
}

/** Pending: an imported (linked) player account still `invited` that never had an invitation row. One that had any (sent, failed, expired) goes through Resend invite (0067). */
const PENDING = `FROM account a JOIN player_account_contacts p ON p.account_id = a.id
  WHERE a.role = 'player' AND a.status = 'invited' AND NOT EXISTS (SELECT 1 FROM invitations i WHERE i.user_id = a.id)`;
export const pendingInvites = async (database: D1Database) => Number((await database.prepare(`SELECT count(*) AS n ${PENDING}`).first<{ n: number }>())?.n ?? 0);

/** Sends the 0067 invite link (no Welcome PDF) to at most `limit` pending accounts, one after the other. Never sends an account a second invitation. */
export async function sendPendingInvites(deps: InviteDeps, limit = INVITE_BATCH): Promise<InviteRun> {
  const { results } = await deps.database.prepare(`SELECT a.id, a.email, a.name ${PENDING} ORDER BY a.createdAt, a.id LIMIT ?`).bind(limit).all<{ id: string; email: string; name: string }>();
  const run: InviteRun = { sent: 0, notSent: 0, refused: 0, failed: 0, notConfigured: 0, remaining: 0 };
  const key: Record<InviteResult, keyof InviteRun> = { sent: "sent", not_sent: "notSent", refused: "refused", failed: "failed", not_configured: "notConfigured" };
  for (const account of results) {
    let result: InviteResult;
    try { result = await issueInvitation(deps, account, { withPdf: false }); } catch { console.error(JSON.stringify({ event: "player_accounts_invite_failed" })); result = "failed"; }
    run[key[result]] += 1;
  }
  run.remaining = await pendingInvites(deps.database);
  console.error(JSON.stringify({ event: "player_accounts_invites", sent: run.sent, failed: run.failed, remaining: run.remaining }));
  return run;
}

/** What an import adds to its report (plan 0097, issue #486). `accountsError` is true when the accounts step failed after the rows were committed; Create accounts finishes it. */
export type AccountReport = { accountsCreated: number; accountsSkipped: SkipCounts; accountsError?: true };

/**
 * The accounts step of an import: creates accounts only and sends no email (issue #486); never throws, never undoes the import. It takes only the database and the guard
 * settings, never a mailer, so an import cannot reach the invite email even when its caller holds one.
 */
export async function accountsAfterImport(deps: AccountDeps, actor: { id: string }, contactIds: readonly string[]): Promise<AccountReport> {
  const { database, environment, testRecipients } = deps;
  try {
    const { created, skipped } = await createAccounts(database, { environment, testRecipients }, actor, contactIds);
    return { accountsCreated: created, accountsSkipped: skipped };
  } catch {
    console.error(JSON.stringify({ event: "player_accounts_after_import_failed" }));
    return { accountsCreated: 0, accountsSkipped: emptySkips(), accountsError: true };
  }
}

export type BackfillReport = { dryRun: boolean; accountsCreated: number; accountsSkipped: SkipCounts; pending: number };

/**
 * Create accounts (issue #486). A dry run (Check counts) only counts: would create, would skip, pending invites. Otherwise it creates the missing accounts over every player
 * contact. It sends no email; Send invites does that.
 */
export async function backfillAccounts(deps: AccountDeps, actor: { id: string }, dryRun: boolean): Promise<BackfillReport> {
  const { database, environment, testRecipients } = deps;
  if (dryRun) {
    const plan = await planAccounts(database, { environment, testRecipients });
    return { dryRun, accountsCreated: plan.create.length, accountsSkipped: plan.skipped, pending: await pendingInvites(database) };
  }
  const { created, skipped } = await createAccounts(database, { environment, testRecipients }, actor);
  return { dryRun, accountsCreated: created, accountsSkipped: skipped, pending: await pendingInvites(database) };
}
