"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { NavLink } from "./nav-link";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { BlurredPreview, Button, ButtonIcon, CountdownStrip, GoldBanner, Icon, Item, ItemGroup, LockedGrid, LockedGridTile, Logo, LogoMark, Modal, PreviewAreaLinks, PreviewFrame, PrimaryAction, PropertyList, PropertyRow, StatusDot, buttonClass } from "@fxp/design-system";
import { REQUEST_LOCKED, opportunitiesLine } from "@/lib/opportunities";
import type { ResultCard } from "@/lib/results";
import { playerDate } from "@/lib/dates";
import { PREVIEW_AREAS, PREVIEW_BACK, PREVIEW_BANNER, PREVIEW_CARD_LINE, PREVIEW_CARD_TITLE, PREVIEW_PROMPT, previewArea } from "@/lib/portal-preview";
import type { PreviewAreaId } from "@/lib/portal-preview";
import type { DraftCv, UnpaidHome } from "@/server/unpaid-home";
import { WelcomeVideoCard } from "./welcome-video";
import { PAY_HREF } from "@/lib/payment-target";

/** Where the payment wizard opens: step 1 on Home, inside the shell (issue #179). */
export { PAY_HREF };
export const PAY_LABEL = "Complete your payment";
export const LOCKED_TITLE = "Unlocks when your payment lands";
export const APPLY_TITLE = "Complete your payment to apply";
/** Issue #391 (R2 §6.2): clubs see the CV once the CV and the video are approved, not at payment. */
export const CV_LOCKED = "Goes live to clubs once your CV and video are approved";

/** Issue #234: the unpaid Home's main button and the modal's pay button (the pack's wording). `PAY_LABEL` stays for the other payment screens. */
export const SECURE_LABEL = "Secure my spot";
export const SPOT_HELD_TITLE = "Spot held";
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
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Not now</Button><NavLink className={buttonClass()} href={PAY_HREF} onClick={onClose}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</NavLink></>} />
  );
}

/** The FXP CV's layout, filled with what the closer entered. Header, name, position, nationality and level are sharp; the rest is placeholder rows, blurred, with no data in them. */
export function DraftCvPreview({ cv }: { cv: DraftCv }) {
  // Issue #658: the nationality is the first passport country; with no passport the fact is left out (no "To be confirmed" row).
  const facts: [string, string | null][] = [["Position", cv.position], ...(cv.nationality ? [["Nationality", cv.nationality] as [string, string]] : []), ["Level", cv.level]];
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

/** Screen 01: the eyebrow over the welcome title. */
export const ACCEPTED_EYEBROW = "You have been accepted";
export const WAITING_INSIDE = "Waiting for you inside";
/** "Welcome, Jordan": the first name of the account's name; "Welcome" without one. */
export const welcomeTitle = (name?: string | null) => { const first = (name ?? "").trim().split(/\s+/)[0]; return first ? `Welcome, ${first}` : "Welcome"; };

/**
 * The unpaid Home (issue #179), screen 01 Accepted of the proposal screens: the deadline strip at the top (the spot held to the offer deadline, a red dot and the live red flip
 * countdown; not shown once expired), the logo, "You have been accepted" over "Welcome, <first name>", the gold-rimmed "A message from Jay" video card, "Waiting for you inside" as
 * four locked tiles (2 by 2), the portal preview links, the market banner, then "Secure my spot" pinned at the bottom with the window line under it.
 * Issue #362: the four cards are real (a card with nothing real to show is left out): CV & Highlights Reel (locked; its tap shows the blurred draft CV and the pay button),
 * Opportunities (the market's count; a tap shows blurred cards), Players like you (open: a tap lists the results with their videos) and Your pathway (open: a tap shows the
 * letter's windows). Markup only: the page passes the data, the tests render it.
 */
export function UnpaidHomeView({ home, name }: { home: UnpaidHome; /** The account's name, for "Welcome, <first name>". */ name?: string | null }) {
  const [prompt, setPrompt] = useState<{ title: string; text: string; cv?: boolean } | null>(null), [marketOpen, setMarketOpen] = useState(false), [video, setVideo] = useState<ResultCard | null>(null);
  const [open, setOpen] = useState<"like-you" | "pathway" | null>(null);
  const { countdown, spotHeld } = home;
  const pathwayLine = home.pathway ? [home.pathway.label, home.pathway.windows].filter(Boolean).join(" · ") : home.program ? `${home.program} Pathway` : "";
  const windowLine = [countdown.text, countdown.date ? `${countdown.date.label} ${countdown.date.about ? "about " : ""}${playerDate(countdown.date.on)}` : ""].filter(Boolean).join(" · ");
  return (
    <div className="admin-grid unpaid-home">
      {spotHeld && spotHeld.deadlineMs !== null
        ? <CountdownStrip className="unpaid-home__strip" line={`${SPOT_HELD_TITLE} until ${spotHeld.timed ? spotHeld.expiresText : `the end of ${spotHeld.expiresText}`}`} deadlineMs={spotHeld.deadlineMs} initialNowMs={spotHeld.nowMs} label="Spot held for" expiredLabel="Offer ended" />
        : spotHeld && <p className="ds-countdown-strip unpaid-home__strip"><span className="ds-countdown-strip__line"><StatusDot tone="urgent" />{SPOT_HELD_TITLE} until {spotHeld.timed ? spotHeld.expiresText : `the end of ${spotHeld.expiresText}`}</span></p>}
      <header className="unpaid-home__lead">
        <LogoMark size={52} />
        <p className="unpaid-home__eyebrow">{ACCEPTED_EYEBROW}</p>
        <h1 className="unpaid-home__title ds-display">{welcomeTitle(name)}</h1>
      </header>
      <WelcomeVideoCard video={home.welcomeVideo} />
      <LockedGrid label={WAITING_INSIDE}>{[
        <LockedGridTile key="cv" title={CV_CARD.title} line={CV_LOCKED} onOpen={() => setPrompt({ title: LOCKED_TITLE, text: CV_CARD.about, cv: true })} className="unpaid-home__cv" />,
        home.market.count > 0 && <LockedGridTile key="opportunities" title={OPPORTUNITIES_CARD} line={opportunitiesLine(home.market.count, home.market.regionsText)} onOpen={() => setMarketOpen(true)} className="unpaid-home__opportunities" />,
        home.likeYou.length > 0 && <LockedGridTile key="like-you" locked={false} icon="trophy" title={LIKE_YOU_CARD.title} line={LIKE_YOU_CARD.line} onOpen={() => setOpen("like-you")} className="unpaid-home__like-you" />,
        pathwayLine && <LockedGridTile key="pathway" locked={false} icon="calendar" title={PATHWAY_CARD} line={[pathwayLine, home.pathway?.target].filter(Boolean).join(". ")} onOpen={home.pathway ? () => setOpen("pathway") : undefined} className="unpaid-home__pathway" />,
      ]}</LockedGrid>
      {home.marketLine && <GoldBanner className="unpaid-home__market-line">{home.marketLine}</GoldBanner>}
      <nav className="unpaid-home__preview" aria-label={PREVIEW_CARD_TITLE}>
        <p className="unpaid-home__preview-line">{PREVIEW_CARD_LINE}</p>
        <PreviewAreaLinks label={PREVIEW_CARD_TITLE} areas={PREVIEW_AREAS} wrap linkPrefix="Preview " />
      </nav>
      <PrimaryAction note={windowLine || undefined}><NavLink className={buttonClass()} href={PAY_HREF}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</NavLink></PrimaryAction>
      {prompt && <PaymentPromptModal title={prompt.title} onClose={() => setPrompt(null)}>{prompt.cv ? <span className="fxp-stack unpaid-home__cv-prompt"><span>{prompt.text}</span><DraftCvPreview cv={home.cv} /></span> : prompt.text}</PaymentPromptModal>}
      {marketOpen && <MarketModal market={home.market} onClose={() => setMarketOpen(false)} />}
      {open === "like-you" && <Modal open onClose={() => setOpen(null)} title={LIKE_YOU_CARD.title} description={LIKE_YOU_CARD.line} footer={<Button type="button" variant="secondary" onClick={() => setOpen(null)}>Close</Button>}>
        <LikeYouList cards={home.likeYou} onPlay={card => { setOpen(null); setVideo(card); }} />
      </Modal>}
      {open === "pathway" && home.pathway && <Modal open onClose={() => setOpen(null)} title={PATHWAY_CARD} description={pathwayLine} footer={<Button type="button" variant="secondary" onClick={() => setOpen(null)}>Close</Button>}>
        <PathwaySteps pathway={home.pathway} />
      </Modal>}
      {video?.videoUrl && <Modal open onClose={() => setVideo(null)} title={`${video.label} · ${video.outcome}`} description={[video.route, video.country, video.month].filter(Boolean).join(" · ")}
        footer={<Button type="button" variant="secondary" onClick={() => setVideo(null)}>Close</Button>}><ResultVideo url={video.videoUrl} title={`${video.label}: ${video.outcome}`} /></Modal>}
    </div>
  );
}

/** Issue #362: one result under "Players like you": who, what and where; "Watch" when it has a video. */
/** The Players like you tile's modal body: each result, the route first, with Watch only on a result with a video. */
export function LikeYouList({ cards, onPlay }: { cards: ResultCard[]; onPlay: (card: ResultCard) => void }) {
  return <ItemGroup>{cards.map(card => <LikeYouItem key={card.id} card={card} onPlay={() => onPlay(card)} />)}</ItemGroup>;
}

/** The Your pathway tile's modal body: the letter's windows, each with its level. Issue #789: window 2 shows its target sentence, or its why line without an ideal level. */
export function PathwaySteps({ pathway }: { pathway: NonNullable<UnpaidHome["pathway"]> }) {
  return <PropertyList aria-label={PATHWAY_CARD}>{pathway.steps.map(step => <PropertyRow key={step.label} label={step.label}>{step.target || step.level || step.why}</PropertyRow>)}</PropertyList>;
}

export function LikeYouItem({ card, onPlay }: { card: ResultCard; onPlay: () => void }) {
  return <Item variant="outline" icon={card.videoUrl ? "play" : "trophy"} title={`${card.label} · ${card.outcome}`} description={[card.route, card.country, card.level, card.month].filter(Boolean).join(" · ")}
    actions={card.videoUrl ? <Button type="button" variant="secondary" size="small" icon="play" onClick={onPlay} aria-label={`Watch ${card.label}'s video`}>Watch</Button> : undefined} />;
}
/** Issue #362: a result's video, played in the portal from its embed address (lib/video-link.ts `videoEmbedUrl`). */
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
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Not now</Button><NavLink className={buttonClass()} href={PAY_HREF} onClick={onClose}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</NavLink></>}>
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
        back={<NavLink className={buttonClass({ variant: "secondary", size: "small" })} href="/player/home"><Icon name="arrow-left" size={16} />{PREVIEW_BACK}</NavLink>}>
        {children}
      </PreviewFrame>
      <PrimaryAction><NavLink className={buttonClass()} href={PAY_HREF}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</NavLink></PrimaryAction>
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
