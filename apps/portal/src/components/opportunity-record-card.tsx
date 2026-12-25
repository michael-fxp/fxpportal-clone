"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, DataTable, FormField, Select, StatusBadge } from "@fxp/design-system";
import { playerDateTime } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { DECLINE_DECISION_LABEL, DECLINE_REASON_LABEL, DECLINE_STAFF, GUARANTEE_LABEL, guaranteeEnded } from "@/lib/opportunity-decline";
import { PRESENTATION_CHANNEL_LABEL, PRESENTATION_KIND_LABEL } from "@/lib/opportunity-presentations";
import type { AdminOpportunityRecord } from "@/server/opportunity-requests";
import { DeclineDecisionButtons } from "./decline-decision";

export const RECORD_COPY = {
  title: "Guarantee and opportunities shown",
  guarantee: "Guarantee",
  matchTitle: "Match to player",
  matchHelp: "The team judged this opportunity a fit and discussed it with the player. The player sees it as Matched for you, gets the matched email and has the reply window to answer.",
  matchNone: "No open opportunity is left to match to this player.",
  matchButton: "Match to player",
  matchDone: "Matched. The player was told in the portal and by email.",
  matchDonePortal: "Matched. The player was told in the portal. The email was not sent.",
  levelLink: "Check the player's level",
  logTitle: "Shown to the player",
  logHelp: "Every opportunity put in front of this player, matched or open, with the opportunity as it was shown, the first time, how they were told and who by, and when it was matched. This record is kept permanently.",
  matchedOn: "Matched",
  logEmpty: "Nothing has been put in front of this player yet.",
} as const;

/**
 * Issue #593 (R3.1 spec 7.1 and 7.2): on the player's page (`opportunities.manage`): the guarantee status, Match to player, the declines of matched opportunities (the team's decision
 * on a reason when the viewer has `flags.manage`) and the permanent presentation log. Dates are in the business zone.
 */
export function OpportunityRecordCard({ contactId, record, canDecide, zone, levelHref }: { contactId: string; record: AdminOpportunityRecord; canDecide: boolean; zone?: string;
  /** Issue #764: where an admin sets this player's level, linked under a match refused for the level. Missing for other staff. */ levelHref?: string }) {
  const router = useRouter();
  const [opportunityId, setOpportunityId] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "error" | "success"; text: string; level?: boolean } | null>(null);
  const { guarantee } = record, ended = guaranteeEnded(guarantee.status);
  async function match() {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/opportunity-match`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ opportunityId }) });
      if (!response.ok) {
        const level = await response.clone().json().then(body => !!(body as { levelBlock?: unknown }).levelBlock, () => false);
        setNotice({ tone: "error", text: await failureMessage(response, "The match could not be saved. Try again."), level }); return;
      }
      const body = await response.json().catch(() => ({})) as { emailed?: boolean };
      setNotice({ tone: "success", text: body.emailed ? RECORD_COPY.matchDone : RECORD_COPY.matchDonePortal }); setOpportunityId(""); router.refresh();
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <h2 className="section-title">{RECORD_COPY.title}</h2>
      <p>
        <strong>{RECORD_COPY.guarantee}</strong>{" "}<StatusBadge tone={ended ? "danger" : "success"}>{GUARANTEE_LABEL[guarantee.status]}</StatusBadge>
        {ended && guarantee.changedAt ? <span className="muted">{" "}since {playerDateTime(guarantee.changedAt, zone)}{guarantee.reason ? ` · ${guarantee.reason}` : ""}</span> : null}
      </p>

      <h3>{RECORD_COPY.matchTitle}</h3>
      <p className="muted">{RECORD_COPY.matchHelp}</p>
      {record.matchable.length === 0 ? <p className="muted">{RECORD_COPY.matchNone}</p> : (
        <div className="fxp-stack">
          <FormField label="Open opportunity">
            <Select value={opportunityId} onChange={event => setOpportunityId(event.target.value)}>
              <option value="">Choose an opportunity</option>
              {record.matchable.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </Select>
          </FormField>
          <div className="fxp-row"><Button type="button" icon="paper-plane" loading={busy} disabled={!opportunityId || busy} onClick={() => void match()}>{RECORD_COPY.matchButton}</Button></div>
        </div>
      )}
      {notice && <Alert tone={notice.tone}>{notice.text}{notice.level && levelHref && <> <a className="link" href={levelHref}>{RECORD_COPY.levelLink}</a></>}</Alert>}

      <h3>{DECLINE_STAFF.title}</h3>
      {record.declines.length === 0 ? <p className="muted">{DECLINE_STAFF.empty}</p> : (
        <ul className="fxp-stack" aria-label={DECLINE_STAFF.title}>
          {record.declines.map(decline => (
            <li key={decline.id} className="fxp-stack">
              <span><strong>{decline.shown}</strong>{" · "}{playerDateTime(decline.createdAt, zone)}</span>
              {decline.action === "decline_anyway"
                ? <span><StatusBadge tone="danger">{GUARANTEE_LABEL.ended_declined_matched}</StatusBadge> <span className="muted">{DECLINE_STAFF.anyway}</span></span>
                : <span>Reason: {decline.reason ? DECLINE_REASON_LABEL[decline.reason] : ""}{decline.note ? <> · <em>{decline.note}</em></> : null}</span>}
              {decline.action === "tell_us_why" && (decline.decision
                ? <span><StatusBadge tone={decline.decision === "guarantee_ended" ? "danger" : "success"}>{DECLINE_DECISION_LABEL[decline.decision]}</StatusBadge>
                  <span className="muted">{" "}{decline.decidedBy ?? ""}{decline.decidedAt ? ` · ${playerDateTime(decline.decidedAt, zone)}` : ""}</span></span>
                : canDecide ? <><span className="muted">{DECLINE_STAFF.decideHelp}</span><DeclineDecisionButtons declineId={decline.id} onChanged={() => router.refresh()} /></>
                  : <StatusBadge tone="warning">{DECLINE_STAFF.waiting}</StatusBadge>)}
            </li>
          ))}
        </ul>
      )}

      <h3>{RECORD_COPY.logTitle}</h3>
      <p className="muted">{RECORD_COPY.logHelp}</p>
      {record.presentations.length === 0 ? <p className="muted">{RECORD_COPY.logEmpty}</p> : (
        <DataTable>
          <thead><tr><th scope="col">Opportunity</th><th scope="col">Kind</th><th scope="col">First shown</th><th scope="col">How told</th><th scope="col">By</th></tr></thead>
          <tbody>
            {record.presentations.map(row => (
              <tr key={row.opportunityId}>
                <td><strong>{row.shown}</strong></td>
                <td>{PRESENTATION_KIND_LABEL[row.kind]}{row.matchedAt ? <div className="muted">{RECORD_COPY.matchedOn} {playerDateTime(row.matchedAt, zone)}{row.matchedBy ? ` · ${row.matchedBy}` : ""}</div> : null}</td>
                <td>{playerDateTime(row.firstPresentedAt, zone)}</td>
                <td>{PRESENTATION_CHANNEL_LABEL[row.channel]}</td>
                <td>{row.by}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </Card>
  );
}
