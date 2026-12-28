"use client";
import { useEffect, useState } from "react";
import { Alert, Button, DecisionHistory, FactStrip, Icon, Modal, ModalActions, PropertyList, PropertyRow, Skeleton, StatusBadge, ToneChip } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { KIND_LABEL, MISMATCH_PAUSE_AT } from "@/lib/opportunities";
import { SOURCE_LABEL, passportNeed, playerLevelLabel, playerRequestsHref, waitingLate, waitingText } from "@/lib/opportunity-request-queue";
import type { FactState, RequestHistoryItem } from "@/lib/opportunity-request-queue";
import { countryName } from "@/lib/payment-plan";
import { positionName } from "@/lib/player-detail";
import type { RequestPreview } from "@/server/opportunity-request-queue";
import { MATCHED_CHIP, OpportunityStateBadge, staffLockBody } from "./opportunity-request-parts";
import { RequestActions, requestBadgeText, requestTone, useRequestActions } from "./opportunity-request-actions";

const time = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
const TONE = { sent_to_club: "success", not_a_fit: "danger", closed: "neutral", requested: "neutral" } as const;
export const historyItems = (items: readonly RequestHistoryItem[]) => items.map(item => ({
  id: item.id, title: item.title, meta: `${item.by} · ${time(item.at)}`, reason: item.note ?? undefined, tone: item.status ? TONE[item.status] : "neutral" as const,
}));

/** A fact with its verdict in words, so colour is never the only signal. */
function Verdict({ state, value, need, words }: { state: FactState; value: string; need: string; words: { ok: string; off: string; unknown: string } }) {
  return <span className="fxp-stack request-fact"><span>{value}</span><ToneChip tone={state === "ok" ? "success" : state === "off" ? "danger" : "warning"}>{words[state]}</ToneChip><small className="muted">{need}</small></span>;
}
function OpenLink({ href, icon, children }: { href: string; icon: "file-pdf" | "film" | "globe"; children: string }) {
  return <a className="ds-link-text__link" href={href} target="_blank" rel="noopener noreferrer"><Icon name={icon} size={16} /><span className="ds-link-text__label">{children}</span><Icon name="external-link" size={14} /></a>;
}

/** The body of the preview: does the player fit, what blocks them, the role, their CV and video, and what was decided. Pure, so a test can render it. */
export function RequestPreviewBody({ preview }: { preview: RequestPreview }) {
  const { request, role, fit, pause, locks } = preview, archived = request.opportunityState === "archived";
  return (
    <div className="fxp-stack">
      <div className="fxp-row">
        <StatusBadge tone={requestTone(request.stage)}>{requestBadgeText(request)}</StatusBadge>
        {request.matched && MATCHED_CHIP}
        <ToneChip>{request.guardianName ? `Sent by guardian: ${request.guardianName}` : request.source === "matched" ? SOURCE_LABEL.matched : "Sent by the player"}</ToneChip>
        <OpportunityStateBadge state={request.opportunityState} />
        {request.status === "requested" && <ToneChip tone={waitingLate(request.createdAt, Date.parse(preview.now)) ? "danger" : "neutral"}>{`Waiting ${waitingText(request.createdAt, Date.parse(preview.now))}`}</ToneChip>}
      </div>
      {request.contactId && <p><a className="link" href={playerRequestsHref(request.contactId)}>Open full player profile</a></p>}
      {locks.map(lock => <Alert key={lock.reason} tone="error" title={lock.line}>{staffLockBody(lock.reason)}</Alert>)}
      {preview.unpaid && !locks.length && <Alert tone="error" title="Balance not paid in full">Send to club is refused until it is.</Alert>}
      {pause.paused && <Alert tone="warning" title={pause.automatic ? "Requests paused automatically" : "Requests paused by the team"}>{pause.reason ?? "No reason given."}</Alert>}
      {request.status !== "closed" && archived && <Alert tone="warning" title="This opportunity is archived">The request cannot be sent to the club.</Alert>}
      {request.status !== "closed" && request.opportunityState === "closed" && <Alert tone="warning" title="This opportunity is closed">You can still send the request to the club, after a confirmation.</Alert>}
      <FactStrip className="request-facts" aria-label="Player fit" facts={[
        { label: "Level vs minimum", value: <Verdict state={fit.levelState} value={playerLevelLabel(fit)} need={`Minimum: ${fit.minimum}`} words={{ ok: "At or above", off: "Below minimum", unknown: "Not set" }} /> },
        { label: "Passport fit", value: <Verdict state={fit.passportState} value={fit.passport ?? "Unknown"} need={`Role: ${passportNeed(role.passport)}`} words={{ ok: "Fits", off: "Does not fit", unknown: "Not known" }} /> },
        { label: "Age range", value: <Verdict state={fit.ageState} value={fit.age === null ? "Unknown" : `${fit.age} years`} need={`Role: ${fit.ageRange ?? "any age"}`} words={{ ok: "Fits", off: "Outside the range", unknown: "Not known" }} /> },
        { label: "Mismatches", figure: true, value: `${preview.mismatches} of ${MISMATCH_PAUSE_AT}` },
      ]} />
      <h3 className="section-title">Role</h3>
      <PropertyList aria-label="Role details" labelWidth={150}>
        <PropertyRow label="Country">{countryName(role.country)}</PropertyRow>
        {role.division && <PropertyRow label="League or division">{role.division}</PropertyRow>}
        <PropertyRow label="Positions wanted">{role.positions.map(positionName).join(", ")}</PropertyRow>
        <PropertyRow label="Player's positions">{preview.positions.map(positionName).join(", ") || "Not known"}</PropertyRow>
        <PropertyRow label="Trial or signing">{KIND_LABEL[role.kind]}</PropertyRow>
        {role.timing && <PropertyRow label="Timing">{role.timing}</PropertyRow>}
        {role.salary && <PropertyRow label="Salary">{role.salary}</PropertyRow>}
        {role.perks && <PropertyRow label="Perks">{role.perks}</PropertyRow>}
        {role.requirements && <PropertyRow label="Requirements">{role.requirements}</PropertyRow>}
        <PropertyRow label="Opportunity date">{role.opportunityOn}</PropertyRow>
      </PropertyList>
      <h3 className="section-title">CV and video</h3>
      <div className="fxp-row">
        {preview.cvHref ? <OpenLink href={preview.cvHref} icon="file-pdf">Open CV</OpenLink> : <span className="muted">No CV to show.</span>}
        {preview.videoHref ? <OpenLink href={preview.videoHref} icon="film">Highlight video</OpenLink> : <span className="muted">No video link.</span>}
        {preview.transfermarktHref && <OpenLink href={preview.transfermarktHref} icon="globe">Transfermarkt</OpenLink>}
      </div>
      <h3 className="section-title">History</h3>
      <DecisionHistory items={historyItems(preview.history)} />
    </div>
  );
}

/**
 * Issue #862: the preview of one request, opened from its row or from `?request=<id>` (a notice, the Dashboard). It reads the request itself, so it opens whatever the table shows.
 * `onChanged` runs after a status was saved.
 */
export function RequestPreviewModal({ requestId, onClose, onChanged }: { requestId: string; onClose: () => void; onChanged: () => void }) {
  const [preview, setPreview] = useState<RequestPreview | null>(null), [error, setError] = useState(""), [version, setVersion] = useState(0);
  const { busy, notice, begin, dialogs } = useRequestActions(() => { setVersion(value => value + 1); onChanged(); });
  useEffect(() => {
    const stop = new AbortController();
    (async () => {
      try {
        const response = await fetch(`/api/opportunity-requests/${encodeURIComponent(requestId)}`, { cache: "no-store", signal: stop.signal });
        if (!response.ok) { const message = await failureMessage(response, "The request could not be loaded. Try again."); if (!stop.signal.aborted) setError(message); return; }
        const found = await response.json() as RequestPreview;
        if (!stop.signal.aborted) { setPreview(found); setError(""); }
      } catch { if (!stop.signal.aborted) setError("We could not reach the server. Try again."); }
    })();
    return () => stop.abort();
  }, [requestId, version]);
  const request = preview?.request;
  return (
    <Modal open size="lg" layout="panel" onClose={onClose} title={request ? request.playerName : "Player request"} description={request ? `${request.title} · ${request.detail}` : undefined} footerAlign="end"
      footer={!error && preview && request && (request.status === "closed" ? <p className="muted">This request is closed. Its status cannot change.</p> : <>
        <ModalActions><div className="fxp-row" role="group" aria-label="Request actions"><RequestActions request={request} busy={!!busy} onSet={action => begin(request, action, { mismatches: preview.mismatches, paused: preview.pause.paused })} /></div></ModalActions>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      </>)}>
      {error ? <Alert tone="error" title="The request could not be shown">{error} <Button type="button" variant="clear" size="small" onClick={() => setVersion(value => value + 1)}>Try again</Button></Alert>
        : !preview || !request ? <Skeleton variant="block" height={320} label="Loading the request" />
        : <RequestPreviewBody preview={preview} />}
      {dialogs}
    </Modal>
  );
}
