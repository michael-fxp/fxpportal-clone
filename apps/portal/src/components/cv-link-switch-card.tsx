"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, Card, CardHeader, ConfirmModal } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { CV_LINK_BATCH, CV_LINK_SKIPS, CV_LINK_SKIP_LABEL, cvLinkPreviewText, cvLinkRunText, cvLinkTargetText } from "@/lib/cv-link-switch";
import type { CvLinkReport, CvLinkSkip } from "@/lib/cv-link-switch";
import { linkHost } from "@/lib/cv-ghl-import";
import { NavLink } from "./nav-link";

/** Players listed per reason before "Show all". */
const LISTED = 25;

async function postCvLinks(dryRun: boolean): Promise<CvLinkReport> {
  const response = await fetch("/api/players/import/cv-links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dryRun }) });
  if (!response.ok) throw new Error(await failureMessage(response, "The CV links could not be switched. Try again."));
  return response.json() as Promise<CvLinkReport>;
}

/** The players of one report: the next batch with the link they have now (its host only), then the skipped players under their reason. */
function CvLinkLists({ report }: { report: CvLinkReport }) {
  const [all, setAll] = useState<ReadonlySet<CvLinkSkip>>(new Set());
  const groups = CV_LINK_SKIPS.map(reason => ({ reason, players: report.skips.filter(player => player.reason === reason) })).filter(group => group.players.length);
  return (
    <div className="fxp-stack">
      {report.dryRun && report.next.length > 0 && <div className="fxp-stack">
        <p className="muted">Next {report.next.length} to switch ({report.toSwitch} in all):</p>
        <ul className="cv-import-failures">
          {report.next.map(player => <li key={player.contactId}><NavLink className="link" href={`/players/${encodeURIComponent(player.contactId)}`}>{player.name}</NavLink> <span className="muted">{linkHost(player.from) || "no link yet"}</span></li>)}
        </ul>
      </div>}
      {groups.map(({ reason, players }) => (
        <div className="fxp-stack" key={reason}>
          <p className="muted">{CV_LINK_SKIP_LABEL[reason]}: {players.length}</p>
          <ul className="cv-import-failures">
            {(all.has(reason) ? players : players.slice(0, LISTED)).map(player => <li key={player.contactId}><NavLink className="link" href={`/players/${encodeURIComponent(player.contactId)}`}>{player.name}</NavLink></li>)}
          </ul>
          {players.length > LISTED && !all.has(reason) && <ActionStack><Button type="button" variant="secondary" size="small" onClick={() => setAll(value => new Set([...value, reason]))}>Show all ({players.length - LISTED} more)</Button></ActionStack>}
        </div>
      ))}
    </div>
  );
}

/**
 * Switch CV links to the portal (issue #652): existing players' GHL CV Link goes from Google Drive to their hosted CV link. Preview changes nothing and shows the address the links get;
 * Update stays off until a Preview has run, switches at most 25 per press behind a confirm that shows the same address. Players whose hosted link would say "CV not available" are skipped
 * and listed with the reason. When GHL is read-only the server refuses Update and says so.
 */
export function CvLinkSwitchCard() {
  const [busy, setBusy] = useState<"" | "preview" | "update">(""), [error, setError] = useState(""), [confirm, setConfirm] = useState(false), [report, setReport] = useState<CvLinkReport | null>(null);
  async function run(dryRun: boolean) {
    setBusy(dryRun ? "preview" : "update"); setError("");
    try { setReport(await postCvLinks(dryRun)); setConfirm(false); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "The CV links could not be switched. Try again."); }
    finally { setBusy(""); }
  }
  const tone = !report ? "info" : report.dryRun ? "info" : report.failed ? "error" : "success";
  return (
    <Card>
      <CardHeader title="Switch CV links to the portal" />
      <div className="fxp-stack">
        <p className="muted">Changes the GHL CV Link of existing players from Google Drive to their portal CV link, for players whose CV page shows a CV. Preview first; it changes nothing. Each press switches at most {CV_LINK_BATCH}. Each change keeps the old link in the audit log. Players whose CV page would say CV not available are skipped and listed. No email or notice is sent. Update opens after a Preview.</p>
        <ActionStack notice={<>{error && !confirm && <Alert tone="error">{error}</Alert>}{report && <Alert tone={tone}>{report.dryRun ? cvLinkPreviewText(report) : cvLinkRunText(report)} Links get the address {cvLinkTargetText(report.target)}.</Alert>}</>}>
          <Button type="button" variant="secondary" icon="eye" loading={busy === "preview"} disabled={!!busy} onClick={() => void run(true)}>Preview</Button>
          <Button type="button" icon="link" disabled={!!busy || !report} onClick={() => { setError(""); setConfirm(true); }}>Update</Button>
        </ActionStack>
        {report && <CvLinkLists report={report} />}
      </div>
      {confirm && report && <ConfirmModal open title="Switch CV links" confirmLabel="Update" busy={busy === "update"} error={error}
        description={`Writes ${cvLinkTargetText(report.target)} to the GHL CV Link of up to ${CV_LINK_BATCH} players, one after the other. A player GHL refuses is skipped and listed; a failure every player would meet stops the press. Each old link is kept in the audit log. No email or notice is sent.`}
        onConfirm={() => void run(false)} onClose={() => { setConfirm(false); setError(""); }} />}
    </Card>
  );
}
