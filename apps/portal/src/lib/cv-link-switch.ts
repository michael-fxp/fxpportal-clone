import { CV_IMPORT_BATCH } from "./cv-ghl-import";
import { hostedCvPage } from "./cv";

/*
 * Issue #652 (epic #657): "Switch CV links to the portal" (Players › Import from GHL). Existing players' GHL CV Link still points at a Google Drive file, even when their CV is in the
 * portal. This switches it to the hosted link `<APP_URL>/cv/<contact id>`, the page that shows the CV, in batches of 25 behind a dry run.
 * Pure: the rules and the report types, shared by the server and the card. Nothing here reads or writes anything.
 */

/** Players switched per press, the same 25 as Import approved CVs. */
export const CV_LINK_BATCH = CV_IMPORT_BATCH;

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
export const CV_LINK_SKIP_LABEL: Record<CvLinkSkipReason, string> = {
  not_in_ghl: "Not in GHL (portal-only player)",
  already_portal: "Already switched",
  no_portal_cv: "No approved CV in the portal",
  no_partner_copy: "No partner copy yet, so the link would show CV not available",
  check_failed: "Could not be checked now, try again",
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
 * Is this link the player's own hosted link? Any address with the path `/cv/<contact id>` counts, whatever its origin: staging reads the production location, so a player production
 * already switched must not show as a change there, and a trailing slash, a query or a fragment does not make another link.
 */
export function isPortalCvLink(link: string, contactId: string): boolean {
  let url: URL;
  try { url = new URL(link); } catch { return false; }
  return (url.protocol === "https:" || url.protocol === "http:") && url.pathname.replace(/\/+$/, "") === hostedCvPage(contactId);
}

/** The reason a player is skipped before the hosted link needs checking, or null when it does. The server reads `hosted` only for these players (it costs reads). */
export function cvLinkEarlySkip(row: Pick<CvLinkRow, "contactId" | "inGhl" | "link" | "cv">): CvLinkSkipReason | null {
  if (!row.inGhl) return "not_in_ghl";
  if (isPortalCvLink(row.link, row.contactId)) return "already_portal";
  return row.cv.state === "approved" ? null : "no_portal_cv";
}

/** The reason one player is skipped, or null when the link is switched. */
function skipReason(row: CvLinkRow): CvLinkSkipReason | null {
  const early = cvLinkEarlySkip(row);
  if (early || row.cv.state !== "approved") return early;
  switch (row.cv.hosted) {
    case "shown": return null;
    // A portal CV with no file to show lost its file; a legacy CV has no confirmed partner copy.
    case "unavailable": return row.cv.portalFlow ? "no_portal_cv" : "no_partner_copy";
    default: return "check_failed";
  }
}

/** Splits the players into the ones to switch (with the link they have and the link they get) and the skipped ones with their reason, in the order given. */
export function planCvLinkSwitch(rows: readonly CvLinkRow[], origin: string): CvLinkPlan {
  const plan: CvLinkPlan = { switch: [], skip: [] };
  for (const row of rows) {
    const reason = skipReason(row);
    if (reason) plan.skip.push({ contactId: row.contactId, reason });
    else plan.switch.push({ contactId: row.contactId, from: row.link, to: cvPortalLink(origin, row.contactId) });
  }
  return plan;
}

export const cvLinkSkipCounts = (plan: Pick<CvLinkPlan, "skip">): Record<CvLinkSkipReason, number> => {
  const counts = Object.fromEntries(CV_LINK_SKIP_REASONS.map(reason => [reason, 0])) as Record<CvLinkSkipReason, number>;
  for (const { reason } of plan.skip) counts[reason] += 1;
  return counts;
};

/** Why Update would not write: GHL is read-only here (GHL_READ_ONLY, or staging with its GHL switch off), or this is staging, whose location is production's. */
export type CvLinkWrites = { allowed: true } | { allowed: false; reason: "read_only" | "staging" };
export const CV_LINK_WRITES_REFUSED: Record<"read_only" | "staging", string> = {
  read_only: "GHL is read-only here, so Update changes nothing. Preview still works.",
  staging: "Staging writes to the production GHL location, so the switch never runs here. Preview still works.",
};

/** Why one switch failed. `ghl`: GHL did not take the write (nothing was saved for this player); `no_field`: the location has no CV Link field; `other`: anything else, logged by event name only. */
export type CvLinkFailure = "ghl" | "no_field" | "other";
export const CV_LINK_FAILURE_LABEL: Record<CvLinkFailure, string> = { ghl: "GHL did not accept the change", no_field: "GHL has no CV Link field", other: "The change could not be saved" };

export type CvLinkPlayer = { contactId: string; name: string };
/** The part of a report both presses share: what the plan found, the skipped players listed with their reason, and whether Update may write. */
export type CvLinkSummary = { writes: CvLinkWrites; skipped: Record<CvLinkSkipReason, number>; skips: (CvLinkPlayer & { reason: CvLinkSkipReason })[] };
/** Preview: how many would change, and the next batch (with the old link). Nothing is written. */
export type CvLinkPreview = { dryRun: true; toSwitch: number; next: (CvLinkPlayer & { from: string })[] } & CvLinkSummary;
/** Update: switched (GHL first, then the copy), unchanged (already switched meanwhile), the failure that stopped the batch, and how many still wait. */
export type CvLinkRun = { dryRun: false; switched: number; unchanged: number; failed: (CvLinkPlayer & { reason: CvLinkFailure }) | null; remaining: number } & CvLinkSummary;
export type CvLinkReport = CvLinkPreview | CvLinkRun;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const skippedText = (skipped: Record<CvLinkSkipReason, number>) => CV_LINK_SKIP_REASONS.filter(reason => skipped[reason] > 0).map(reason => `${CV_LINK_SKIP_LABEL[reason]}: ${skipped[reason]}`).join(". ") || "none";

/** The Preview sentence. */
export function cvLinkPreviewText(report: CvLinkPreview): string {
  const total = Object.values(report.skipped).reduce((sum, n) => sum + n, 0);
  return `Preview only, nothing changed: ${plural(report.toSwitch, "player")} would change. Skipped: ${total}${total ? ` (${skippedText(report.skipped)})` : ""}.${report.writes.allowed ? "" : ` ${CV_LINK_WRITES_REFUSED[report.writes.reason]}`}`;
}

/** The Update sentence. */
export function cvLinkRunText(report: CvLinkRun): string {
  const stopped = report.failed ? ` Stopped at ${report.failed.name}: ${CV_LINK_FAILURE_LABEL[report.failed.reason]}.` : "";
  return `CV links switched: ${report.switched}. Already switched meanwhile: ${report.unchanged}.${stopped} Remaining: ${report.remaining}${report.remaining ? `, press again to switch the next ${CV_LINK_BATCH}` : ""}.`;
}
