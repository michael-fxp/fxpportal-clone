"use client";
import { useEffect, useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, BlurredPreview, Button, ButtonIcon, Checkbox, FormField, Icon, MarketHeader, RadioGroup, SampleBlock, StatusDot, OpportunityBadge, OpportunityCard, OpportunityGuide, OpportunityList, PillTabs, Textarea, opportunityActionClass } from "@fxp/design-system";
import { LOCKED_TITLE, MISMATCH_NOTICE, REQUEST_TICK, lockActionLabel, pausedLine, salaryLine } from "@/lib/opportunities";
import { SettleDateCard } from "./settle-date-card";
import type { LiveOpportunityCard } from "@/lib/opportunities";
import { failureMessage } from "@/lib/http";
import type { PlayerOpportunities, RequestedCard } from "@/server/opportunity-requests";
import { replyHoursOf, respondLine, timeLeft } from "@/lib/opportunity-responses";
import type { ResponseAnswer } from "@/lib/opportunity-responses";
import { DECLINE_NOTE_MAX, DECLINE_REASONS, DECLINE_STEP } from "@/lib/opportunity-decline";
import type { DeclineAction, DeclineReason } from "@/lib/opportunity-decline";
import { OPPORTUNITY_CHECKS, OPPORTUNITY_GUIDE_TITLE, OPPORTUNITY_VIDEO_FAILED, OPPORTUNITY_VIDEO_LABEL } from "@/lib/opportunity-guide";
import { MATCHED_TAG } from "@/lib/opportunity-presentations";
import { LEVEL_BLOCK_MESSAGE } from "@/lib/levels";

type Tab = "fits" | "all" | "requested";
const TABS = [{ value: "fits", label: "Fits me" }, { value: "all", label: "All" }, { value: "requested", label: "Requested" }] as const;
const EMPTY: Record<Tab, string> = {
  fits: "No open opportunity fits your profile right now. All shows every open role.",
  all: "No open opportunities right now. New ones show here when clubs are looking.",
  requested: "You have not requested an opportunity yet.",
};

/** The request step (decision 5): "Request this opportunity", then the required tick "I believe I meet the requirements" (issue #489) and Send request. Refusals show under the button. */
function RequestAction({ card, paused, preview = false }: { card: LiveOpportunityCard; /** Paused (#231) or locked (#264): the button shows, disabled; the page's alert says why. */ paused: boolean;
  /** Issue #272: the portal preview. The button shows locked: no request step, no fetch. */ preview?: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false), [ticked, setTicked] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (card.matched) return <p className="ds-opportunities__note"><Icon name="info" size={16} /> {MATCHED_TAG}. Answer it in Requested.</p>;
  if (card.request) return <button type="button" className={opportunityActionClass} disabled>Requested</button>;
  // Issue #764: the level message only when the level is what blocks; position, age and passport keep the profile line.
  if (!card.fits) return <p className="ds-opportunities__note">{card.levelBlock ? LEVEL_BLOCK_MESSAGE[card.levelBlock] : "View only. This role does not match your profile."}</p>;
  if (preview) return <button type="button" className={opportunityActionClass} disabled><Icon name="lock-simple" size={18} />Request this opportunity</button>;
  if (paused) return <button type="button" className={opportunityActionClass} disabled>Request this opportunity</button>;
  async function send() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/player/opportunities/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ opportunityId: card.id, confirmed: true }) });
      if (!response.ok) { setError(await failureMessage(response, "The request could not be sent. Try again.")); return; }
      router.refresh();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }
  if (!confirming) return <button type="button" className={opportunityActionClass} onClick={() => setConfirming(true)}><ButtonIcon name="paper-plane" motion="fly" />Request this opportunity</button>;
  return (
    <>
      <Checkbox label={REQUEST_TICK} checked={ticked} onChange={event => setTicked(event.target.checked)} />
      <button type="button" className={opportunityActionClass} disabled={!ticked || busy} onClick={() => void send()}><ButtonIcon name="paper-plane" motion="fly" />{busy ? "Sending…" : "Send request"}</button>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

/** The clock for the countdown: now, then every minute. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  return now;
}

/** What the player reads after a decline: the page refreshes and the card moves on, so the words live in the view, not the card. */
export const DECLINE_DONE: Record<DeclineAction, string> = {
  tell_us_why: "Thank you. The team will review your reason and send you a message with the outcome. Your guarantee does not change until they decide.",
  decline_anyway: "You declined this opportunity. Your guarantee has ended and the team has been told.",
};

/**
 * Issue #593 (spec 7.2): Not interested on a Matched opportunity opens this step instead of answering. Tell us why asks for a reason and a note and waits for the team; Decline anyway
 * declines at once. Back closes the step with nothing sent. An Open opportunity never shows it.
 */
export function DeclineStep({ request, onClose, onDone }: { request: RequestedCard; onClose: () => void; onDone: (action: DeclineAction) => void }) {
  const router = useRouter();
  const [telling, setTelling] = useState(false), [reason, setReason] = useState<DeclineReason | "">(""), [note, setNote] = useState(""), [busy, setBusy] = useState<DeclineAction | null>(null), [error, setError] = useState("");
  async function send(body: { action: DeclineAction; reason?: DeclineReason; note?: string }) {
    setBusy(body.action); setError("");
    try {
      const response = await fetch(`/api/player/opportunities/requests/${encodeURIComponent(request.id)}/decline`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "Your answer could not be saved. Try again.")); return; }
      onDone(body.action); router.refresh();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(null); }
  }
  return (
    <section className="fxp-stack" aria-label="Decline a matched opportunity">
      <p>{DECLINE_STEP.intro}</p>
      <p>{DECLINE_STEP.review}</p>
      {telling ? (
        <>
          <FormField label={DECLINE_STEP.reason} required>
            <RadioGroup name={`decline-reason-${request.id}`} options={DECLINE_REASONS} value={reason} onChange={value => setReason(value as DeclineReason)} />
          </FormField>
          <FormField label={DECLINE_STEP.note} required>
            <Textarea value={note} maxLength={DECLINE_NOTE_MAX} rows={3} onChange={event => setNote(event.target.value)} />
          </FormField>
          <div className="fxp-row">
            <Button icon="paper-plane" disabled={!reason || !note.trim() || !!busy} onClick={() => reason && void send({ action: "tell_us_why", reason, note })}>{busy === "tell_us_why" ? "Sending…" : DECLINE_STEP.send}</Button>
            <Button variant="secondary" disabled={!!busy} onClick={() => setTelling(false)}>{DECLINE_STEP.back}</Button>
          </div>
        </>
      ) : (
        <div className="fxp-row">
          <Button icon="messages" disabled={!!busy} onClick={() => setTelling(true)}>{DECLINE_STEP.tellUsWhy}</Button>
          <Button variant="secondary" icon="close" disabled={!!busy} onClick={() => void send({ action: "decline_anyway" })}>{busy === "decline_anyway" ? "Saving…" : DECLINE_STEP.declineAnyway}</Button>
          <Button variant="clear" disabled={!!busy} onClick={onClose}>{DECLINE_STEP.back}</Button>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}

/**
 * Issue #267: the Respond card's body: the countdown and Interested / Not interested. The notice sits under the buttons. Issue #593: the line names the window the row was given
 * (48 hours now), and on a Matched opportunity Not interested opens the decline step (`DeclineStep`); on an Open one it answers at once.
 */
function RespondAction({ request, onDeclined }: { request: RequestedCard; onDeclined: (action: DeclineAction) => void }) {
  const router = useRouter(), now = useNow();
  const [busy, setBusy] = useState<ResponseAnswer | null>(null), [error, setError] = useState(""), [declining, setDeclining] = useState(false);
  const deadline = Date.parse(request.response?.deadlineAt ?? ""), over = !(deadline > now);
  async function send(answer: ResponseAnswer) {
    setBusy(answer); setError("");
    try {
      const response = await fetch(`/api/player/opportunities/requests/${encodeURIComponent(request.id)}/response`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer }) });
      if (!response.ok) { setError(await failureMessage(response, "Your answer could not be saved. Try again.")); return; }
      router.refresh();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(null); }
  }
  return (
    <>
      <p className="ds-opportunities__note"><Icon name="clock" size={16} /> {respondLine(request.response ? replyHoursOf(request.response) : 48)} <strong className="ds-opportunities__deadline" suppressHydrationWarning><StatusDot tone="urgent" />{timeLeft(deadline, now)}</strong></p>
      {declining ? <DeclineStep request={request} onClose={() => setDeclining(false)} onDone={onDeclined} /> : (
        <div className="fxp-row">
          <Button icon="check" disabled={over || !!busy} onClick={() => void send("interested")}>{busy === "interested" ? "Saving…" : "Interested"}</Button>
          <Button variant="secondary" icon="close" disabled={over || !!busy} onClick={() => (request.matched ? setDeclining(true) : void send("not_interested"))}>{busy === "not_interested" ? "Saving…" : "Not interested"}</Button>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

/**
 * The live player's Opportunities tab (issue #231, Premium Directions screen 10). The first card of a tab is open; the others show View, which opens them.
 * Fits me and All offer the request on a fitting role; All shows the others as view only. Requested lists the player's requests with their status (no withdraw).
 * Issue #272: in the portal preview (`preview`) the cards are sample content (the "Sample" tag), the request buttons are locked (no fetch), and the Requested list sits blurred
 * under the open tab, since the tabs do not switch inside the preview.
 * Issue #825: above the roles on Fits me and All, what to check before a request, with the team's video when one is set (`videoUrl`). Watching is optional and gates nothing. Nothing is asked of the video's host before the player presses Play, and the preview has no video.
 */
export function PlayerOpportunitiesView({ data, initialTab = "fits", videoUrl = null, preview }: { data: PlayerOpportunities; initialTab?: Tab; videoUrl?: string | null; preview?: { requestedLocked: string } }) {
  const [tab, setTab] = useState<Tab>(initialTab), [openId, setOpenId] = useState<string | null>(null), [declined, setDeclined] = useState<DeclineAction | null>(null);
  const cards = tab === "fits" ? data.fits : data.all;
  const isOpen = (id: string, index: number) => (openId === null ? index === 0 : openId === id);
  // Issue #267: a club response waiting for the player's answer leads the Requested tab and is flagged on the others.
  const waiting = data.requested.filter(request => request.stage === "club_responded");
  const requested = [...waiting, ...data.requested.filter(request => request.stage !== "club_responded")];
  const requestedList = (
    <OpportunityList label="Requested" empty={EMPTY.requested}>
      {requested.map(request => (
        <OpportunityCard key={request.id} title={request.title} detail={request.detail} open={request.stage === "club_responded"}
          badge={<>{request.matched && <OpportunityBadge tone="gold">{MATCHED_TAG}</OpportunityBadge>}<OpportunityBadge tone={request.status === "sent_to_club" ? "gold" : "muted"}>{request.statusLabel}</OpportunityBadge></>}>
          {request.stage === "club_responded" && !preview ? <RespondAction request={request} onDeclined={setDeclined} /> : null}
        </OpportunityCard>
      ))}
    </OpportunityList>
  );
  const offered = (
    <OpportunityList label={tab === "fits" ? "Fits me" : "All"} empty={EMPTY[tab === "requested" ? "fits" : tab]}>
      {cards.map((card, index) => (
        <OpportunityCard key={card.id} title={card.title} detail={card.detail} note={card.salary ? salaryLine(card.salary) : undefined} chips={card.chips} facts={card.facts} open={isOpen(card.id, index)} onView={() => setOpenId(card.id)}
          highlight={card.strong || card.matched} badge={card.matched ? <OpportunityBadge tone="gold">{MATCHED_TAG}</OpportunityBadge> : card.strong ? <OpportunityBadge tone="positive">Strong fit</OpportunityBadge> : undefined}>
          <RequestAction card={card} paused={data.pause.paused || data.lock.locked} preview={!!preview} />
        </OpportunityCard>
      ))}
    </OpportunityList>
  );
  return (
    <div className="ds-opportunities">
      <MarketHeader eyebrow="Live opportunities" title="Clubs looking now" />
      <PillTabs label="Opportunities" idPrefix="opportunities" tabs={TABS} value={tab} onChange={value => { setTab(value); setOpenId(null); }} />
      {/* Issue #264: an overdue payment locks requests; issue #276: so does overdue onboarding. The line says why and links to the payment page or to Home's score. */}
      {/* Issue #502: every reason that holds is listed, each with its link (a migrated player's membership, approved CV and linked video). */}
      {data.lock.locked && tab !== "requested" && (data.lock.reasons.length > 1
        ? <Alert tone="error" title={LOCKED_TITLE}><ul aria-label="Why Apply is locked">{data.lock.reasons.map(item => (
            <li key={item.reason}><strong>{item.title}.</strong> {item.message} <a className="link" href={item.href}>{lockActionLabel(item)}</a></li>
          ))}</ul></Alert>
        : <Alert tone="error" title={data.lock.title}>{data.lock.message} <a className="link" href={data.lock.href}>{lockActionLabel(data.lock)}</a></Alert>)}
      {/* Issue #297: under the balance lock, the settle-date question (or the agreed date) sits below the line that caused it. */}
      {data.lock.locked && tab !== "requested" && data.settle && <SettleDateCard card={data.settle} />}
      {data.pause.paused && tab !== "requested" && <Alert tone="warning">{pausedLine(data.pause.reason)}</Alert>}
      {declined && <Alert tone={declined === "decline_anyway" ? "warning" : "success"}>{DECLINE_DONE[declined]}</Alert>}
      {waiting.length > 0 && tab !== "requested" && (
        <Alert tone="warning" title={waiting.every(request => request.matched) ? MATCHED_TAG : waiting.some(request => request.matched) ? "Waiting for your answer" : "A club responded"}>
          {respondLine(waiting[0].response ? replyHoursOf(waiting[0].response) : 48)} <button type="button" className="link" onClick={() => { setTab("requested"); setOpenId(null); }}>Answer now</button>
        </Alert>
      )}
      {tab !== "requested" && <OpportunityGuide title={OPPORTUNITY_GUIDE_TITLE} checks={OPPORTUNITY_CHECKS} note={MISMATCH_NOTICE} videoSrc={preview ? null : videoUrl} videoLabel={OPPORTUNITY_VIDEO_LABEL} videoFailed={OPPORTUNITY_VIDEO_FAILED} />}
      <div id="opportunities-panel" role="tabpanel" aria-labelledby={`opportunities-tab-${tab}`}>
        {tab === "requested" ? requestedList : preview ? <SampleBlock>{offered}</SampleBlock> : offered}
      </div>
      {preview && <BlurredPreview message={preview.requestedLocked}>{requestedList}</BlurredPreview>}
      {tab === "requested" && <p className="ds-opportunities__note"><Icon name="info" size={16} /> {MISMATCH_NOTICE}</p>}
    </div>
  );
}
