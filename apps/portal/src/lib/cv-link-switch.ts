import { CV_IMPORT_BATCH } from "./cv-ghl-import";
import { hostedCvPage } from "./cv";

/*
 * Issue #652 (epic #657): "Switch CV links to the portal" (Players › Import from GHL). Existing players' GHL CV Link still points at a Google Drive file, even when their CV is in the
 * portal. This switches it to the hosted link `<APP_URL>/cv/<contact id>`, the page that shows the CV, in batches of 25 behind a dry run.
 * Pure: the rules and the report types, shared by the server and the card. Nothing here reads or writes anything.
 */

/** Players switched per press, the same 25 as Import approved CVs. */
export const CV_LINK_BATCH = CV_IMPORT_BATCH;
/**
 * Most players whose hosted link one press checks against storage (D1 and R2 reads). A press has a read budget (D1 allows 1,000 queries per Worker invocation), so Preview and Update each
 * stop checking at this many and say how many were left unchecked. Players the database alone settles (no CV, no partner copy, already switched) cost nothing and are always listed.
 */
export const CV_LINK_CHECKS = 100;

/** The audit action of one switch. Its metadata holds the old link (`from`), so the change can be undone. */
export const CV_LINK_AUDIT_ACTION = "cv.link_switched";

/**
 * Why a player is not switched. A closed set: a player gets the first reason that applies, in this order.
 * - `not_in_ghl`: a portal-only player (a `skipped-` contact ID); GHL has no contact to write.
 * - `already_portal`: the CV Link already is this player's hosted link.
 * - `no_portal_cv`: no approved CV with a file in the portal, or its file is gone from storage.
 * - `no_partner_copy`: an approved CV whose hosted link would say "CV not available" (no confirmed partner copy; redaction incomplete or not tried).
 * - `check_failed`: the hosted link could not be checked now (a read failed). The next run tries again.
 */
export const CV_LINK_SKIP_REASONS = ["not_in_ghl", "already_portal", "no_portal_cv", "no_partner_copy", "check_failed"] as const;
export type CvLinkSkipReason = typeof CV_LINK_SKIP_REASONS[number];
/**
 * Why a player is skipped while Update writes (found only then; `not_in_ghl` is also a plan reason, for a contact GHL answers 404 for): the player's own change was refused, so the press goes on.
 * - `changed_in_ghl`: the CV Link in GHL is not the one the portal last copied, so someone changed it there; it is left as it is until the next Sync with GHL.
 * - `too_large`: the player's GHL contact is too large for the portal's copy.
 * - `rejected`: GHL (400 or 422) or the portal's own check refused this player's change.
 */
export const CV_LINK_RUN_SKIPS = ["changed_in_ghl", "too_large", "rejected"] as const;
export type CvLinkRunSkip = typeof CV_LINK_RUN_SKIPS[number];
/** Every reason a report can give for a player that is not switched, in the order a report lists them. */
export type CvLinkSkip = CvLinkSkipReason | CvLinkRunSkip;
export const CV_LINK_SKIPS: readonly CvLinkSkip[] = [...CV_LINK_SKIP_REASONS, ...CV_LINK_RUN_SKIPS];
export const CV_LINK_SKIP_LABEL: Record<CvLinkSkip, string> = {
  not_in_ghl: "Not in GHL (portal-only player)",
  already_portal: "Already switched",
  no_portal_cv: "No approved CV in the portal",
  no_partner_copy: "No partner copy yet, so the link would show CV not available",
  check_failed: "Could not be checked now, try again",
  changed_in_ghl: "CV Link was changed in GHL since the last sync (run Sync with GHL, then Preview)",
  too_large: "GHL contact is too large for the portal's copy",
  rejected: "GHL or the portal refused the change for this player",
};

/** What the hosted link `/cv/<id>` does for the player's approved CV: it shows the CV, it says "CV not available", or the check itself failed. */
export type CvLinkHosted = "shown" | "unavailable" | "unread";
/** The player's CV as far as the switch cares. `hosted` is only read for a player who is not skipped for an earlier reason (`cvLinkEarlySkip`). */
export type CvLinkCv = { state: "none" } | { state: "approved"; portalFlow: boolean; hosted?: CvLinkHosted };
/** One player as the plan sees them: `link` is the GHL CV Link as the D1 copy holds it (trimmed, "" for none). */
export type CvLinkRow = { contactId: string; inGhl: boolean; link: string; cv: CvLinkCv };

export type CvLinkPlan = { switch: { contactId: string; from: string; to: string }[]; skip: { contactId: string; reason: CvLinkSkipReason }[] };

/** The hosted link of a player on this portal's address (`origin` is the origin of APP_URL, so staging and local runs make their own). */
export const cvPortalLink = (origin: string, contactId: string) => new URL(hostedCvPage(contactId), origin).href;

/**
 * Is this link the player's own hosted link? With no `origin`, any address with the path `/cv/<contact id>` counts: where Update cannot write (staging reads the production location) a player
 * production already switched must not show as a change. With the `origin` links point at (where Update can write), only a link on that address counts, so a wrong address a past run wrote is
 * seen as not switched and a run with the right one repairs it. A trailing slash, a query or a fragment does not make another link.
 */
export function isPortalCvLink(link: string, contactId: string, origin?: string): boolean {
  let url: URL;
  try { url = new URL(link); } catch { return false; }
  return (url.protocol === "https:" || url.protocol === "http:") && url.pathname.replace(/\/+$/, "") === hostedCvPage(contactId) && (origin === undefined || url.origin === origin);
}

/** The reason a player is skipped before the hosted link needs checking, or null when it does. The server reads `hosted` only for these players (it costs reads). `origin`: see `isPortalCvLink`. */
export function cvLinkEarlySkip(row: Pick<CvLinkRow, "contactId" | "inGhl" | "link" | "cv">, origin?: string): CvLinkSkipReason | null {
  if (!row.inGhl) return "not_in_ghl";
  if (isPortalCvLink(row.link, row.contactId, origin)) return "already_portal";
  return row.cv.state === "approved" ? null : "no_portal_cv";
}

/** The reason one player is skipped, or null when the link is switched. */
export function cvLinkSkipReason(row: CvLinkRow, origin?: string): CvLinkSkipReason | null {
  const early = cvLinkEarlySkip(row, origin);
  if (early || row.cv.state !== "approved") return early;
  switch (row.cv.hosted) {
    case "shown": return null;
    // A portal CV with no file to show lost its file; a legacy CV has no confirmed partner copy.
    case "unavailable": return row.cv.portalFlow ? "no_portal_cv" : "no_partner_copy";
    default: return "check_failed";
  }
}

/**
 * Splits the players into the ones to switch (with the link they have and the link they get) and the skipped ones with their reason, in the order given. `anyHost`: a link on any
 * address counts as switched (where Update cannot write); else only one on `origin` does.
 */
export function planCvLinkSwitch(rows: readonly CvLinkRow[], origin: string, anyHost = false): CvLinkPlan {
  const plan: CvLinkPlan = { switch: [], skip: [] };
  for (const row of rows) {
    const reason = cvLinkSkipReason(row, anyHost ? undefined : origin);
    if (reason) plan.skip.push({ contactId: row.contactId, reason });
    else plan.switch.push({ contactId: row.contactId, from: row.link, to: cvPortalLink(origin, row.contactId) });
  }
  return plan;
}

export const cvLinkSkipCounts = (plan: Pick<CvLinkPlan, "skip">): Record<CvLinkSkip, number> => {
  const counts = Object.fromEntries(CV_LINK_SKIPS.map(reason => [reason, 0])) as Record<CvLinkSkip, number>;
  for (const { reason } of plan.skip) counts[reason] += 1;
  return counts;
};

/**
 * Why Update would not write. `read_only`: GHL is read-only here (GHL_READ_ONLY, or staging with its GHL switch off). `staging`: this is staging, whose location is production's.
 * `not_https`: the APP_URL is an http address and GHL is not a local stub. `no_domain`: the APP_URL has no domain name (localhost), which the portal's link rule would not read back.
 */
export type CvLinkRefusal = "read_only" | "staging" | "not_https" | "no_domain";
export type CvLinkWrites = { allowed: true } | { allowed: false; reason: CvLinkRefusal };
export const CV_LINK_WRITES_REFUSED: Record<CvLinkRefusal, string> = {
  read_only: "GHL is read-only here, so Update changes nothing. Preview still works.",
  staging: "Staging writes to the production GHL location, so the switch never runs here. Preview still works.",
  not_https: "CV links are only written from an https APP_URL, so Update changes nothing. Preview still works.",
  no_domain: "CV links need an APP_URL with a domain name, not localhost, so Update changes nothing. Preview still works.",
};

/** Why one switch stopped the press. `ghl`: GHL did not take the write for a reason every player would meet (it is down, rate-limited or refuses the token); `no_field`: the location has no CV Link field; `other`: anything else (a database failure), logged by event name only. */
export type CvLinkFailure = "ghl" | "no_field" | "other";
export const CV_LINK_FAILURE_LABEL: Record<CvLinkFailure, string> = { ghl: "GHL did not accept the change", no_field: "GHL has no CV Link field", other: "The change could not be saved" };

/**
 * What one player's switch came to. `skipped`: a failure about this player only, so the press goes on and lists them. `stop`: a failure every player would meet, so the press ends there
 * and the next press resumes. `unchanged`: the player's link already was the target.
 */
export type CvLinkOutcome =
  | { kind: "switched" }
  | { kind: "unchanged" }
  | { kind: "skipped"; reason: "not_in_ghl" | CvLinkRunSkip }
  | { kind: "stop"; reason: CvLinkFailure };

export type CvLinkPlayer = { contactId: string; name: string };
/** The part of a report both presses share: the address links point at (`<target>/cv/<contact ID>`), what the plan found, the skipped players listed with their reason, and whether Update may write. */
export type CvLinkSummary = { target: string; writes: CvLinkWrites; skipped: Record<CvLinkSkip, number>; skips: (CvLinkPlayer & { reason: CvLinkSkip })[] };
/** Preview: how many would change, and the next batch (with the old link). `unchecked`: players left unchecked for the read budget (`CV_LINK_CHECKS`). Nothing is written. */
export type CvLinkPreview = { dryRun: true; toSwitch: number; unchecked: number; next: (CvLinkPlayer & { from: string })[] } & CvLinkSummary;
/** Update: switched (GHL first, then the copy), unchanged (already switched meanwhile), skipped just now, the failure that stopped the batch, and how many still wait (not yet looked at). */
export type CvLinkRun = { dryRun: false; switched: number; unchanged: number; skippedNow: number; failed: (CvLinkPlayer & { reason: CvLinkFailure }) | null; remaining: number } & CvLinkSummary;
export type CvLinkReport = CvLinkPreview | CvLinkRun;

/*
 * Issue #667: the same switch for one player after each approval (a portal CV, an imported CV, a staff-attached CV, a replaced CV) and after a partner copy is confirmed, so the
 * batch switch never has to run again. The outcome is kept in the CV history: a switch as the batch's `cv.link_switched` row (with the old link), anything else as one
 * `cv.link_not_switched` row with its reason. A player whose link already is the hosted link gets no row.
 */
/** The audit action of a CV Link not switched after an approval. Its metadata holds the reason (`CvLinkAfterReason`). */
export const CV_LINK_NOT_SWITCHED_ACTION = "cv.link_not_switched";
/** What started the switch: an approval, or an admin's confirmation of the partner copy (the hosted link of a legacy CV shows a CV only from then). */
export type CvLinkTrigger = "approval" | "partner_copy";
/** Why one player's link was not switched after an approval: the plan's reasons, a refused write, a failure, `no_app_url` (APP_URL or GHL's settings could not be read) or `no_copy` (no D1 copy of the player yet). */
export type CvLinkAfterReason = CvLinkSkip | CvLinkRefusal | CvLinkFailure | "no_app_url" | "no_copy";
export type CvLinkAfter = { kind: "switched" } | { kind: "not_switched"; reason: CvLinkAfterReason };

const BATCH_RETRIES = "Switch CV links to the portal (Players › Import from GHL) can try again";
/** The CV history's words for each reason (staff only). */
export const CV_LINK_AFTER_LABEL: Record<CvLinkAfterReason, string> = {
  not_in_ghl: "this player is not in GHL",
  already_portal: "it already is the portal link",
  no_portal_cv: "the hosted link has no CV file to show",
  no_partner_copy: "the hosted link shows CV not available until a partner copy is confirmed",
  check_failed: `the hosted link could not be checked. ${BATCH_RETRIES}`,
  changed_in_ghl: "the CV Link was changed in GHL since the last sync. Run Sync with GHL, then Switch CV links to the portal",
  too_large: "the GHL contact is too large for the portal's copy",
  rejected: "GHL or the portal refused the change for this player",
  read_only: "GHL is read-only here",
  staging: "staging never writes to the production GHL location",
  not_https: "CV links are only written from an https APP_URL",
  no_domain: "CV links need an APP_URL with a domain name",
  ghl: `GHL did not answer or did not accept the change, so it may not be saved. ${BATCH_RETRIES}`,
  no_field: "GHL has no CV Link field",
  other: `the change could not be saved. ${BATCH_RETRIES}`,
  no_app_url: `the portal address or the GHL settings could not be read. ${BATCH_RETRIES}`,
  no_copy: "the portal has no copy of this player yet. Run Sync with GHL, then Switch CV links to the portal",
};

/** One CV Link row of the CV history: a switch (an approval's or the batch's) with the old link, or a link not switched with its reason. */
export type CvLinkHistoryEntry = { id: string; at: string; actorName: string | null } & ({ kind: "switched"; from: string; to: string; batch: boolean } | { kind: "not_switched"; reason: CvLinkAfterReason; trigger: CvLinkTrigger });

/** The CV history title of a CV Link row. */
export function cvLinkHistoryTitle(entry: CvLinkHistoryEntry): string {
  const by = entry.actorName ? ` by ${entry.actorName}` : "";
  if (entry.kind === "switched") return `GHL CV Link set to the portal link${entry.batch ? " (Switch CV links to the portal)" : ""}${by}. Old link: ${entry.from || "none"}`;
  return `GHL CV Link not set${entry.trigger === "partner_copy" ? " after the partner copy was confirmed" : ""}: ${CV_LINK_AFTER_LABEL[entry.reason]}.`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const skippedText = (skipped: Record<CvLinkSkip, number>) => CV_LINK_SKIPS.filter(reason => skipped[reason] > 0).map(reason => `${CV_LINK_SKIP_LABEL[reason]}: ${skipped[reason]}`).join(". ") || "none";

/** The address a link gets, as the Preview and the confirm box show it. */
export const cvLinkTargetText = (target: string) => `${target}/cv/<contact ID>`;

/** The Preview sentence. */
export function cvLinkPreviewText(report: CvLinkPreview): string {
  const total = Object.values(report.skipped).reduce((sum, n) => sum + n, 0);
  const unchecked = report.unchecked ? ` ${plural(report.unchecked, "more player")} not checked in this Preview (it checks up to ${CV_LINK_CHECKS}); Update checks them as it goes.` : "";
  return `Preview only, nothing changed: ${plural(report.toSwitch, "player")} would change. Skipped: ${total}${total ? ` (${skippedText(report.skipped)})` : ""}.${unchecked}${report.writes.allowed ? "" : ` ${CV_LINK_WRITES_REFUSED[report.writes.reason]}`}`;
}

/** The Update sentence. */
export function cvLinkRunText(report: CvLinkRun): string {
  const skipped = report.skippedNow ? ` Skipped just now: ${report.skippedNow} (listed below).` : "";
  const stopped = report.failed ? ` Stopped at ${report.failed.name}: ${CV_LINK_FAILURE_LABEL[report.failed.reason]}.` : "";
  return `CV links switched: ${report.switched}. Already switched meanwhile: ${report.unchanged}.${skipped}${stopped} Remaining: ${report.remaining}${report.remaining ? `, press again to switch the next ${CV_LINK_BATCH}` : ""}.`;
}
