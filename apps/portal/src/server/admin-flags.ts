import { ADMIN_FLAGS_HREF, ADMIN_FLAG_BODY, ADMIN_FLAG_LABEL, adminFlagDetailLines, adminFlagHref, isAdminFlagKind, parseAdminFlagDetails } from "@/lib/admin-flags";
import type { AdminFlagDetails, AdminFlagKind } from "@/lib/admin-flags";
import { applicantName } from "@/lib/player-approvals";
import { can } from "@/lib/permissions";
import type { FlowDeps } from "./payment-flow";
import { requireSameOrigin } from "./security";

/**
 * Issue #592 (R3.1 spec 7.3): the admin flags. The later R3 work raises a flag with `raiseAdminFlag` and clears it with `resolveAdminFlag`; the Flags page reads `listAdminFlags`.
 * - `onceKey` makes raising idempotent: the same key raises one flag, however many times the job runs (the second call changes nothing and tells nobody).
 * - A flag is about a player account, a registration or both. A new flag is one in-app notice and one email to the funds reviewers (`sendFlagNotice`, as the payment flags are).
 * - This module stays light (the Flags page and its Resolve route load it): the notice and email code, which pulls in the payment flow, loads only when a flag is raised (issue #545).
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const nowIso = (deps: { now?: () => number }) => new Date((deps.now ?? Date.now)()).toISOString();

export type RaiseAdminFlag = { kind: AdminFlagKind; accountId?: string | null; submissionId?: string | null; details?: AdminFlagDetails; onceKey: string };

/** Raises a flag once per `onceKey`. Resolves `{ id, raised }`: `raised` is false when the key was used before (the existing flag's id). Throws on a bad kind, key or subject. */
export async function raiseAdminFlag(deps: FlowDeps, input: RaiseAdminFlag): Promise<{ id: string; raised: boolean }> {
  const accountId = input.accountId ?? null, submissionId = input.submissionId ?? null, onceKey = input.onceKey.trim();
  if (!isAdminFlagKind(input.kind)) throw new Error("Unknown flag kind.");
  if (!onceKey || onceKey.length > 200) throw new Error("A flag needs a once key of 1 to 200 characters.");
  if (!accountId && !submissionId) throw new Error("A flag needs an account or a registration.");
  const { database } = deps, at = nowIso(deps), id = (deps.newId ?? (() => crypto.randomUUID()))();
  const inserted = await database.prepare("INSERT INTO admin_flags (id, kind, account_id, submission_id, details_json, once_key, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(once_key) DO NOTHING")
    .bind(id, input.kind, accountId, submissionId, JSON.stringify(input.details ?? {}), onceKey, at).run();
  if (!inserted.meta.changes) return { id: (await database.prepare("SELECT id FROM admin_flags WHERE once_key = ?").bind(onceKey).first<{ id: string }>())?.id ?? id, raised: false };
  try {
    const [{ sendFlagNotice }, { fundsReviewers }] = await Promise.all([import("./flag-notice"), import("./payment-flow-contact")]);
    const name = await subjectName(database, accountId, submissionId);
    const audience = (await fundsReviewers(database)).map(row => ({ ...row, as: "admin" as const }));
    await sendFlagNotice(deps, { kind: input.kind, name, href: ADMIN_FLAGS_HREF, submissionId, open: "Open the flags" }, audience, at);
  } catch { log("admin_flag_notice_failed"); }
  return { id, raised: true };
}

/** The player's name: the registration's, else the account's name or email, else "A player". */
async function subjectName(database: D1Database, accountId: string | null, submissionId: string | null): Promise<string> {
  const row = await database.prepare("SELECT s.answers_json, a.name, a.email FROM (SELECT 1) LEFT JOIN onboarding_submissions s ON s.id = ?1 LEFT JOIN account a ON a.id = ?2")
    .bind(submissionId, accountId).first<{ answers_json: string | null; name: string | null; email: string | null }>();
  return (row?.answers_json ? registrationName(row.answers_json) : "") || row?.name?.trim() || row?.email || "A player";
}
const registrationName = (answersJson: string) => { try { return applicantName(JSON.parse(answersJson) as { firstName: string; lastName: string }); } catch { return ""; } };

/**
 * Resolves an open flag, by id or by the once key it was raised with (so a job can clear its own flag). `by` is the staff account, or "system" for a job.
 * True when this call resolved it; false for an unknown or already resolved flag (a second resolve changes nothing).
 */
export async function resolveAdminFlag(database: D1Database, flag: { id: string } | { onceKey: string }, by: string, at = new Date().toISOString()): Promise<boolean> {
  const [column, value] = "id" in flag ? ["id", flag.id] : ["once_key", flag.onceKey];
  const result = await database.prepare(`UPDATE admin_flags SET resolved_at = ?, resolved_by = ? WHERE ${column} = ? AND resolved_at IS NULL`).bind(at, by, value).run();
  return result.meta.changes > 0;
}

/**
 * SQL for "`column` starts with the bound prefix" (one bind: the prefix). Never LIKE here: D1 refuses a LIKE pattern over 50 bytes, and a flag's once key starts with a submission id
 * (a UUID, 36 bytes) plus the kind, so every such LIKE fails on real data (issue #633) while the short seed ids hide it.
 */
export const startsWithSql = (column: string) => `instr(${column}, ?) = 1`;

/**
 * Issue #594: the "Short payment over tolerance" flags of instalment `seq` (one per shortfall, each keyed `short_payment:<submission>:<seq>:<recorded total>` by `shortPaymentNotices`)
 * are done once the instalment is covered: a top-up within the tolerance, Funds received or the approver's override. Resolves every open one; answers how many.
 */
export async function resolveShortPaymentFlags(database: D1Database, submissionId: string, seq: number, by: string, at = new Date().toISOString()): Promise<number> {
  let resolved = 0;
  try {
    const { results } = await database.prepare(`SELECT once_key FROM admin_flags WHERE kind = 'short_payment_over_tolerance' AND submission_id = ? AND ${startsWithSql("once_key")} AND resolved_at IS NULL`)
      .bind(submissionId, `short_payment:${submissionId}:${seq}:`).all<{ once_key: string }>();
    for (const row of results) if (await resolveAdminFlag(database, { onceKey: row.once_key }, by, at)) resolved++;
  } catch { log("short_payment_flag_resolve_failed"); }
  return resolved;
}

export type AdminFlagRow = {
  id: string; kind: AdminFlagKind;
  /** The player, as the team reads the name. */
  name: string;
  /** What happened: the spec's title, the plain-words line and the details ("Due: €50.00"). */
  title: string; body: string; details: string[];
  /** Where staff act on it, or null. */
  href: string | null;
  /** Issue #593: a Decline reason waiting for review carries the decline to decide on (Reason accepted or Guarantee ended); every other flag (and one already decided, which Resolve clears), null. */
  declineId: string | null;
  createdAt: string; resolvedAt: string | null; resolvedBy: string | null;
};
type FlagRecord = { id: string; kind: string; submission_id: string | null; details_json: string; created_at: string; resolved_at: string | null; resolved_by: string | null; answers_json: string | null; name: string | null; email: string | null; decided: number };

const SELECT_FLAGS = `SELECT f.id, f.kind, f.submission_id, f.details_json, f.created_at, f.resolved_at, f.resolved_by, s.answers_json, a.name, a.email,
  EXISTS (SELECT 1 FROM opportunity_declines d WHERE f.once_key = 'decline_review:' || d.id AND d.decision IS NOT NULL) AS decided FROM admin_flags f
  LEFT JOIN onboarding_submissions s ON s.id = f.submission_id LEFT JOIN account a ON a.id = f.account_id`;
/** The open flags, oldest first. */
export async function openAdminFlags(database: D1Database, limit = 500): Promise<AdminFlagRow[]> {
  return (await database.prepare(`${SELECT_FLAGS} WHERE f.resolved_at IS NULL ORDER BY f.created_at, f.id LIMIT ?`).bind(limit).all<FlagRecord>()).results.flatMap(rowOf);
}
/** The flags page's two lists: every open flag (oldest first) and the `resolvedLimit` most recently resolved. */
export async function listAdminFlags(database: D1Database, resolvedLimit = 20): Promise<{ open: AdminFlagRow[]; resolved: AdminFlagRow[] }> {
  const [open, resolved] = await Promise.all([
    openAdminFlags(database),
    database.prepare(`${SELECT_FLAGS} WHERE f.resolved_at IS NOT NULL ORDER BY f.resolved_at DESC, f.id LIMIT ?`).bind(resolvedLimit).all<FlagRecord>(),
  ]);
  return { open, resolved: resolved.results.flatMap(rowOf) };
}
const rowOf = (row: FlagRecord): AdminFlagRow[] => {
  if (!isAdminFlagKind(row.kind)) return [];
  const details = parseAdminFlagDetails(row.details_json), declineId = row.kind === "decline_reason_review" && !row.resolved_at && !row.decided && typeof details.decline_id === "string" ? details.decline_id : null;
  return [{
    id: row.id, kind: row.kind, name: (row.answers_json ? registrationName(row.answers_json) : "") || row.name?.trim() || row.email || "A player",
    title: ADMIN_FLAG_LABEL[row.kind], body: ADMIN_FLAG_BODY[row.kind], details: adminFlagDetailLines(details),
    href: adminFlagHref(row.kind, row.submission_id), declineId, createdAt: row.created_at, resolvedAt: row.resolved_at, resolvedBy: row.resolved_by,
  }];
};

/**
 * POST /api/flags/[id]/resolve: staff (`flags.manage`, same origin) resolve an open flag. 404 for an unknown or already resolved flag, so a second click shows the list as it is.
 */
export async function resolveFlagRoute(request: Request, deps: { database: D1Database; now?: () => number }, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null | undefined, id: string): Promise<Response> {
  const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  try { requireSameOrigin(request); } catch { return json({ error: "Not allowed." }, 403); }
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (user.mustChangePassword || !can(user, "flags.manage")) return json({ error: "Not allowed." }, 403);
  try {
    // Issue #593: a decline waiting for review is resolved by the decision (Reason accepted or Guarantee ended), never by a bare Resolve.
    // A decline the team already decided (its resolve did not go through) can be resolved here: there is no decision left to record.
    const pending = await deps.database.prepare(`SELECT 1 FROM admin_flags f WHERE f.id = ? AND f.kind = 'decline_reason_review' AND f.resolved_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM opportunity_declines d WHERE f.once_key = 'decline_review:' || d.id AND d.decision IS NOT NULL)`).bind(id).first();
    if (pending) return json({ error: "Record Reason accepted or Guarantee ended on this decline instead." }, 409);
    return await resolveAdminFlag(deps.database, { id }, user.id, new Date((deps.now ?? Date.now)()).toISOString()) ? json({ ok: true }) : json({ error: "This flag is already resolved or no longer exists." }, 404);
  } catch { log("admin_flag_resolve_failed"); return json({ error: "The flag could not be resolved. Try again." }, 500); }
}
