"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { BlurredPreview, Button, ButtonIcon, Card, DeadlineCountdown, Icon, Item, ItemGroup, Logo, Modal, PreviewAreaLinks, PreviewFrame, PrimaryAction, PropertyList, PropertyRow, StatTile, StatTiles, StatusDot, WaitingCard, WaitingCards, buttonClass } from "@fxp/design-system";
import { REQUEST_LOCKED, opportunitiesLine } from "@/lib/opportunities";
import type { ResultCard } from "@/lib/results";
import { playerDate } from "@/lib/dates";
import { PREVIEW_AREAS, PREVIEW_BACK, PREVIEW_BANNER, PREVIEW_CARD_LINE, PREVIEW_CARD_TITLE, PREVIEW_PROMPT, previewArea } from "@/lib/portal-preview";
import type { PreviewAreaId } from "@/lib/portal-preview";
import type { DraftCv, UnpaidHome } from "@/server/unpaid-home";
import { WelcomeVideo } from "./welcome-video";

/** Where the payment wizard opens: step 1 on Home, inside the shell (issue #179). */
export const PAY_HREF = "/player/home?step=onboarding";
export const PAY_LABEL = "Complete your payment";
export const LOCKED_TITLE = "Unlocks when your payment lands";
export const APPLY_TITLE = "Complete your payment to apply";
/** Issue #391 (R2 §6.2): clubs see the CV once the CV and the video are approved, not at payment. */
export const CV_LOCKED = "Goes live to clubs once your CV and video are approved";

/** Issue #234: the unpaid Home's main button and the modal's pay button (the pack's wording). `PAY_LABEL` stays for the other payment screens. */
export const SECURE_LABEL = "Secure my spot";
export const SPOT_HELD_TITLE = "Spot held";
export const VIDEO_TITLE = "A message from Jay";
/** Issue #362: the four cards of "What is waiting for you", in order. A card with nothing real to show is left out: no card ever says "None yet". */
export const WAITING_TITLE = "What is waiting for you";
export const CV_CARD = { title: "CV & Highlights Reel", about: "Your FXP CV and highlights reel, made with the team and sent to clubs once both are approved." } as const;
export const OPPORTUNITIES_CARD = "Opportunities";
export const LIKE_YOU_CARD = { title: "Players like you", line: "FXP players on your route or at your level. Tap to watch." } as const;
export const PATHWAY_CARD = "Your pathway";

/**
 * The one modal of the unpaid Home (issue #179): a locked feature or Apply says what the payment unlocks, with the pay button. Reused for every prompt.
 */
export function PaymentPromptModal({ title, children, onClose }: { title: string; children?: ReactNode; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={title} description={children}
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Not now</Button><Link className={buttonClass()} href={PAY_HREF} onClick={onClose}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</Link></>} />
  );
}

/** The FXP CV's layout, filled with what the closer entered. Header, name, position, nationality and level are sharp; the rest is placeholder rows, blurred, with no data in them. */
export function DraftCvPreview({ cv }: { cv: DraftCv }) {
  const facts: [string, string | null][] = [["Position", cv.position], ["Nationality", cv.nationality], ["Level", cv.level]];
  const header = (
    <div className="draft-cv__header">
      <Logo width={40} />
      <div className="draft-cv__identity">
        <p className="draft-cv__eyebrow">Player CV · Draft</p>
        <h3 className="draft-cv__name">{cv.name}</h3>
      </div>
      <dl className="draft-cv__facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "To be confirmed"}</dd></div>)}</dl>
    </div>
  );
  const bars = (count: number) => Array.from({ length: count }, (_, index) => <span key={index} className="draft-cv__bar" style={{ width: `${92 - index * 13}%` }} />);
  return (
    <BlurredPreview className="draft-cv" sharp={header} message={CV_LOCKED}>
      <div className="draft-cv__body">
        {[4, 3, 3, 2].map((count, index) => <div key={index} className="draft-cv__section"><span className="draft-cv__bar draft-cv__bar--head" />{bars(count)}</div>)}
      </div>
    </BlurredPreview>
  );
}

/**
 * The unpaid Home (issue #179), in the pack's order (issue #234): the spot held (the offer deadline, not shown once expired), "A message from Jay", "What is waiting for you", the
 * portal preview, then the market line with the days to the window. Issue #362: the countdown reads "7d 15h 26m"; "What is waiting for you" is four real cards: CV & Highlights
 * Reel (the blurred draft CV, locked), Opportunities (the market's count; a tap shows blurred cards), Players like you (open, with videos) and Your pathway (the letter's windows).
 * A card with nothing real to show is left out. "Secure my spot" is the main button, last in the markup so it stays pinned at the bottom on a phone. Markup only: the page passes
 * the data, the tests render it.
 */
export function UnpaidHomeView({ home }: { home: UnpaidHome }) {
  const [prompt, setPrompt] = useState<{ title: string; text: string } | null>(null), [marketOpen, setMarketOpen] = useState(false), [video, setVideo] = useState<ResultCard | null>(null);
  const { countdown, spotHeld } = home;
  return (
    <div className="admin-grid unpaid-home">
      <h1 className="sr-only">Home</h1>
      {spotHeld && (
        <Card className="fxp-stack unpaid-home__spot">
          <h2 className="section-title ds-display">{SPOT_HELD_TITLE}</h2>
          <p className="muted unpaid-home__held"><StatusDot tone="urgent" />Your place is held until {spotHeld.timed ? spotHeld.expiresText : `the end of ${spotHeld.expiresText}`}.</p>
          {spotHeld.deadlineMs !== null && <DeadlineCountdown variant="units" deadlineMs={spotHeld.deadlineMs} initialNowMs={spotHeld.nowMs} label="Held for" expiredLabel="Offer ended" />}
        </Card>
      )}
      <Card highlight className="fxp-stack unpaid-home__video"><h2 className="section-title ds-eyebrow">{VIDEO_TITLE}</h2><WelcomeVideo url={home.videoUrl} /></Card>
      <Card className="fxp-stack unpaid-home__tiles">
        <h2 className="section-title ds-eyebrow">{WAITING_TITLE}</h2>
        <WaitingCards label={WAITING_TITLE}>{[
          <WaitingCard key="cv" icon="file-doc" title={CV_CARD.title} line={CV_LOCKED} locked onOpen={() => setPrompt({ title: LOCKED_TITLE, text: CV_CARD.about })} className="unpaid-home__cv">
            <DraftCvPreview cv={home.cv} />
          </WaitingCard>,
          home.market.count > 0 && <WaitingCard key="opportunities" icon="opportunities" title={OPPORTUNITIES_CARD} line={opportunitiesLine(home.market.count, home.market.regionsText)} locked
            onOpen={() => setMarketOpen(true)} className="unpaid-home__opportunities" />,
          home.likeYou.length > 0 && <WaitingCard key="like-you" icon="trophy" title={LIKE_YOU_CARD.title} line={LIKE_YOU_CARD.line} className="unpaid-home__like-you">
            <ItemGroup>{home.likeYou.map(card => <LikeYouItem key={card.id} card={card} onPlay={() => setVideo(card)} />)}</ItemGroup>
          </WaitingCard>,
          home.pathway ? <WaitingCard key="pathway" icon="calendar" title={PATHWAY_CARD} line={[home.pathway.label, home.pathway.windows].filter(Boolean).join(" · ")} className="unpaid-home__pathway">
            <PropertyList aria-label={PATHWAY_CARD}>{home.pathway.steps.map(step => <PropertyRow key={step.label} label={step.label}>{step.level}</PropertyRow>)}</PropertyList>
          </WaitingCard> : home.program ? <WaitingCard key="pathway" icon="calendar" title={PATHWAY_CARD} line={`${home.program} Pathway`} className="unpaid-home__pathway" /> : null,
        ]}</WaitingCards>
      </Card>
      <Card className="fxp-stack unpaid-home__preview">
        <h2 className="section-title ds-eyebrow">{PREVIEW_CARD_TITLE}</h2>
        <p className="muted">{PREVIEW_CARD_LINE}</p>
        <PreviewAreaLinks label={PREVIEW_CARD_TITLE} areas={PREVIEW_AREAS} wrap linkPrefix="Preview " />
      </Card>
      <Card className="fxp-stack unpaid-home__market">
        <h2 className="section-title ds-eyebrow">Transfer window</h2>
        {home.marketLine && <p className="unpaid-home__market-line"><Icon name="globe" size={16} />{home.marketLine}</p>}
        {home.daysToWindow && <StatTiles><StatTile value={home.daysToWindow.days} label={home.daysToWindow.label} tone="muted" /></StatTiles>}
        <Item icon="clock" tone="info" title={countdown.text}
          description={countdown.date ? `${countdown.date.label} ${countdown.date.about ? "about " : ""}${playerDate(countdown.date.on)}` : undefined} />
      </Card>
      <PrimaryAction><Link className={buttonClass()} href={PAY_HREF}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</Link></PrimaryAction>
      {prompt && <PaymentPromptModal title={prompt.title} onClose={() => setPrompt(null)}>{prompt.text}</PaymentPromptModal>}
      {marketOpen && <MarketModal market={home.market} onClose={() => setMarketOpen(false)} />}
      {video?.videoUrl && <Modal open onClose={() => setVideo(null)} title={`${video.label} · ${video.outcome}`} description={[video.route, video.country, video.month].filter(Boolean).join(" · ")}
        footer={<Button type="button" variant="secondary" onClick={() => setVideo(null)}>Close</Button>}><ResultVideo url={video.videoUrl} title={`${video.label}: ${video.outcome}`} /></Modal>}
    </div>
  );
}

/** Issue #362: one result under "Players like you": who, what and where; "Watch" when it has a video. */
export function LikeYouItem({ card, onPlay }: { card: ResultCard; onPlay: () => void }) {
  return <Item variant="outline" icon={card.videoUrl ? "play" : "trophy"} title={`${card.label} · ${card.outcome}`} description={[card.route, card.country, card.level, card.month].filter(Boolean).join(" · ")}
    actions={card.videoUrl ? <Button type="button" variant="secondary" size="small" icon="play" onClick={onPlay} aria-label={`Watch ${card.label}'s video`}>Watch</Button> : undefined} />;
}
/** Issue #362: a result's video, played in the portal from its embed address (lib/results.ts `videoEmbedUrl`). */
export function ResultVideo({ url, title }: { url: string; title: string }) {
  return <iframe src={url} title={title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }} />;
}
/**
 * Issue #362: what the Opportunities card opens: the newest opportunities in the player's market, blurred, each with "Complete onboarding to request", and the pay button.
 * Only the card's own fields are in the markup (country, level, position, trial or signing, month): never a club or a salary.
 */
export function MarketModal({ market, onClose }: { market: UnpaidHome["market"]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={opportunitiesLine(market.count, market.regionsText)} description="Opportunities FXP players were offered. Complete onboarding to request ones like these."
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Not now</Button><Link className={buttonClass()} href={PAY_HREF} onClick={onClose}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</Link></>}>
      <div className="fxp-stack unpaid-home__market-cards">
        {market.cards.map(card => (
          <BlurredPreview key={card.id} message={REQUEST_LOCKED}>
            <Item variant="outline" icon="opportunities" title={`${card.kind} · ${card.position}`} description={`${card.country} · ${card.level} · ${card.month}`} />
          </BlurredPreview>
        ))}
      </div>
    </Modal>
  );
}

/**
 * Issue #272: one area of the portal preview: the switcher, "Back to Home" and the sharp banner over the paid view (`children`, inert), then "Secure my spot", the one gold
 * button. A tap on the preview opens the payment prompt.
 */
export function PortalPreview({ area, children }: { area: PreviewAreaId; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const label = PREVIEW_AREAS.find(item => item.id === area)?.label ?? "";
  return (
    <div className="admin-grid unpaid-home portal-preview">
      <h1 className="sr-only">{`Preview: ${label}`}</h1>
      <PreviewFrame banner={PREVIEW_BANNER} areas={PREVIEW_AREAS} current={area} onLockedTap={() => setOpen(true)}
        back={<Link className={buttonClass({ variant: "secondary", size: "small" })} href="/player/home"><Icon name="arrow-left" size={16} />{PREVIEW_BACK}</Link>}>
        {children}
      </PreviewFrame>
      <PrimaryAction><Link className={buttonClass()} href={PAY_HREF}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</Link></PrimaryAction>
      {open && <PaymentPromptModal title={LOCKED_TITLE} onClose={() => setOpen(false)}>{PREVIEW_PROMPT[area]}</PaymentPromptModal>}
    </div>
  );
}

/** Which body the gate shows for the address: the payment wizard (`?step=onboarding` wins), a known preview area, else the unpaid Home. */
export function gateView(params: { get: (name: string) => string | null }): { body: "payment" | "unpaid" } | { body: "preview"; area: PreviewAreaId } {
  if (params.get("step") === "onboarding") return { body: "payment" };
  const area = previewArea(params.get("preview"));
  return area ? { body: "preview", area } : { body: "unpaid" };
}

/**
 * The gate's body (issue #179): the unpaid Home, or the payment wizard when the address asks for step 1 (`?step=onboarding`), or (issue #272) a portal preview (`?preview=<area>`). All are rendered by the layout; this picks one,
 * since a layout does not see the address. Any other page is replaced with Home, every other page being locked until the payment is sent.
 */
export function UnpaidGate({ home, payment, previews }: { home: ReactNode; payment: ReactNode; /** Issue #272: the five preview bodies, picked by `?preview=`. */ previews?: Partial<Record<PreviewAreaId, ReactNode>> }) {
  const pathname = usePathname(), router = useRouter(), params = useSearchParams();
  useEffect(() => { if (pathname !== "/player/home") router.replace("/player/home"); }, [pathname, router]);
  const view = gateView(params);
  return view.body === "payment" ? payment : view.body === "preview" ? previews?.[view.area] ?? home : home;
}
