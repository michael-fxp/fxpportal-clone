"use client";
import { useEffect, useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, BlurredPreview, Button, ButtonIcon, Checkbox, Icon, MarketHeader, SampleBlock, StatusDot, OpportunityBadge, OpportunityCard, OpportunityList, PillTabs, opportunityActionClass } from "@fxp/design-system";
import { LOCKED_TITLE, MISMATCH_NOTICE, REQUEST_TICK, lockActionLabel, pausedLine, salaryLine } from "@/lib/opportunities";
import { SettleDateCard } from "./settle-date-card";
import type { LiveOpportunityCard } from "@/lib/opportunities";
import { failureMessage } from "@/lib/http";
import type { PlayerOpportunities, RequestedCard } from "@/server/opportunity-requests";
import { RESPOND_LINE, timeLeft } from "@/lib/opportunity-responses";
import type { ResponseAnswer } from "@/lib/opportunity-responses";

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
  if (card.request) return <button type="button" className={opportunityActionClass} disabled>Requested</button>;
  if (!card.fits) return <p className="ds-opportunities__note">View only. This role does not match your profile.</p>;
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

/** Issue #267: the Respond card's body: the 24-hour countdown and Interested / Not interested. The notice sits under the buttons. */
function RespondAction({ request }: { request: RequestedCard }) {
  const router = useRouter(), now = useNow();
  const [busy, setBusy] = useState<ResponseAnswer | null>(null), [error, setError] = useState("");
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
      <p className="ds-opportunities__note"><Icon name="clock" size={16} /> {RESPOND_LINE} <strong className="ds-opportunities__deadline" suppressHydrationWarning><StatusDot tone="urgent" />{timeLeft(deadline, now)}</strong></p>
      <div className="fxp-row">
        <Button icon="check" disabled={over || !!busy} onClick={() => void send("interested")}>{busy === "interested" ? "Saving…" : "Interested"}</Button>
        <Button variant="secondary" icon="close" disabled={over || !!busy} onClick={() => void send("not_interested")}>{busy === "not_interested" ? "Saving…" : "Not interested"}</Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

/**
 * The live player's Opportunities tab (issue #231, Premium Directions screen 10). The first card of a tab is open; the others show View, which opens them.
 * Fits me and All offer the request on a fitting role; All shows the others as view only. Requested lists the player's requests with their status (no withdraw).
 * Issue #272: in the portal preview (`preview`) the cards are sample content (the "Sample" tag), the request buttons are locked (no fetch), and the Requested list sits blurred
 * under the open tab, since the tabs do not switch inside the preview.
 */
export function PlayerOpportunitiesView({ data, initialTab = "fits", preview }: { data: PlayerOpportunities; initialTab?: Tab; preview?: { requestedLocked: string } }) {
  const [tab, setTab] = useState<Tab>(initialTab), [openId, setOpenId] = useState<string | null>(null);
  const cards = tab === "fits" ? data.fits : data.all;
  const isOpen = (id: string, index: number) => (openId === null ? index === 0 : openId === id);
  // Issue #267: a club response waiting for the player's answer leads the Requested tab and is flagged on the others.
  const waiting = data.requested.filter(request => request.stage === "club_responded");
  const requested = [...waiting, ...data.requested.filter(request => request.stage !== "club_responded")];
  const requestedList = (
    <OpportunityList label="Requested" empty={EMPTY.requested}>
      {requested.map(request => (
        <OpportunityCard key={request.id} title={request.title} detail={request.detail} open={request.stage === "club_responded"}
          badge={<OpportunityBadge tone={request.status === "sent_to_club" ? "gold" : "muted"}>{request.statusLabel}</OpportunityBadge>}>
          {request.stage === "club_responded" && !preview ? <RespondAction request={request} /> : null}
        </OpportunityCard>
      ))}
    </OpportunityList>
  );
  const offered = (
    <OpportunityList label={tab === "fits" ? "Fits me" : "All"} empty={EMPTY[tab === "requested" ? "fits" : tab]}>
      {cards.map((card, index) => (
        <OpportunityCard key={card.id} title={card.title} detail={card.detail} note={card.salary ? salaryLine(card.salary) : undefined} chips={card.chips} facts={card.facts} open={isOpen(card.id, index)} onView={() => setOpenId(card.id)}
          highlight={card.strong} badge={card.strong ? <OpportunityBadge tone="positive">Strong fit</OpportunityBadge> : undefined}>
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
      {waiting.length > 0 && tab !== "requested" && (
        <Alert tone="warning" title="A club responded">{RESPOND_LINE} <button type="button" className="link" onClick={() => { setTab("requested"); setOpenId(null); }}>Answer now</button></Alert>
      )}
      <div id="opportunities-panel" role="tabpanel" aria-labelledby={`opportunities-tab-${tab}`}>
        {tab === "requested" ? requestedList : preview ? <SampleBlock>{offered}</SampleBlock> : offered}
      </div>
      {preview && <BlurredPreview message={preview.requestedLocked}>{requestedList}</BlurredPreview>}
      <p className="ds-opportunities__note"><Icon name="info" size={16} /> {MISMATCH_NOTICE}</p>
    </div>
  );
}
