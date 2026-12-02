"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { BlurredPreview, Button, ButtonIcon, Card, DeadlineCountdown, Icon, Item, ItemGroup, LockedTile, LockedTiles, Logo, Modal, PreviewAreaLinks, PreviewFrame, PrimaryAction, StatTile, StatTiles, StatusDot, buttonClass } from "@fxp/design-system";
import type { IconName } from "@fxp/design-system";
import { OPPORTUNITIES_LABEL } from "@/lib/opportunities";
import { RESULTS_LABEL } from "@/lib/results";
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
export const CV_LOCKED = "Goes live to clubs when your payment lands";

/** Issue #234: the unpaid Home's main button and the modal's pay button (the pack's wording). `PAY_LABEL` stays for the other payment screens. */
export const SECURE_LABEL = "Secure my spot";
export const SPOT_HELD_TITLE = "Spot held";
export const VIDEO_TITLE = "A message from Jay";
export const NONE_YET = "None yet";

type JourneyTile = { id: string; icon: IconName; title: string; line: string; about: string };
/**
 * Issue #234: the four locked tiles of the pack, in order: Your FXP CV, Opportunities matched, Player results, Your pathway. The two counts are the Home's own lists (0: "None yet");
 * the pathway names the program. Each opens the payment prompt with `about`.
 */
export function journeyTiles(home: Pick<UnpaidHome, "opportunities" | "results" | "program">): JourneyTile[] {
  const count = (n: number, what: string) => (n > 0 ? `${n} ${what}` : NONE_YET);
  return [
    { id: "cv", icon: "file-doc", title: "Your FXP CV", line: "Made with the team and sent to clubs.", about: "Your FXP CV, made with the team and sent to clubs." },
    { id: "opportunities", icon: "opportunities", title: "Opportunities matched", line: count(home.opportunities.length, "matched to your profile"),
      about: "Trials and signings that match your profile. The team puts you forward once your payment lands." },
    { id: "results", icon: "trophy", title: "Player results", line: count(home.results.length, "from FXP players"), about: "What FXP players like you have achieved: trials, signings and moves." },
    { id: "pathway", icon: "calendar", title: "Your pathway", line: home.program ? `${home.program} Pathway` : "Your plan with the team.",
      about: `${home.program ? `The ${home.program} Pathway` : "Your pathway"}: regular check-ins with the team, your CV, highlight video and shortlist, ready for the window.` },
  ];
}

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
 * The unpaid Home (issue #179), in the pack's order (issue #234): the spot held (the offer deadline, not shown once expired), "A message from Jay", the four locked tiles, the market
 * line with the days to the window, the draft CV preview, then the recent opportunities and FXP players' results (issue #184; shown when either has entries). "Secure my spot" is the
 * main button, last in the markup so it stays pinned at the bottom on a phone. Markup only: the page passes the data, the tests render it.
 */
export function UnpaidHomeView({ home }: { home: UnpaidHome }) {
  const [prompt, setPrompt] = useState<{ title: string; text: string } | null>(null);
  const { countdown, spotHeld } = home;
  return (
    <div className="admin-grid unpaid-home">
      <h1 className="sr-only">Home</h1>
      {spotHeld && (
        <Card className="fxp-stack unpaid-home__spot">
          <h2 className="section-title ds-display">{SPOT_HELD_TITLE}</h2>
          <p className="muted unpaid-home__held"><StatusDot tone="urgent" />Your place is held until {spotHeld.timed ? spotHeld.expiresText : `the end of ${spotHeld.expiresText}`}.</p>
          {spotHeld.deadlineMs !== null && <DeadlineCountdown variant="flip" size="inline" deadlineMs={spotHeld.deadlineMs} initialNowMs={spotHeld.nowMs} label="Held for" expiredLabel="Offer ended" />}
        </Card>
      )}
      <Card highlight className="fxp-stack unpaid-home__video"><h2 className="section-title ds-eyebrow">{VIDEO_TITLE}</h2><WelcomeVideo url={home.videoUrl} /></Card>
      <Card className="fxp-stack unpaid-home__tiles">
        <h2 className="section-title ds-eyebrow">What is waiting for you</h2>
        <LockedTiles label="Locked until your payment lands">
          {journeyTiles(home).map(item => <LockedTile key={item.id} icon={item.icon} title={item.title} line={item.line} onOpen={() => setPrompt({ title: LOCKED_TITLE, text: item.about })} />)}
        </LockedTiles>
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
      <Card className="fxp-stack unpaid-home__cv"><h2 className="section-title ds-eyebrow">Your CV draft</h2><DraftCvPreview cv={home.cv} /></Card>
      {(home.opportunities.length > 0 || home.results.length > 0) && (
        <Card className="fxp-stack unpaid-home__lists">
          {home.opportunities.length > 0 && <>
            <h2 className="section-title ds-eyebrow">{OPPORTUNITIES_LABEL}</h2>
            <ItemGroup>
              {home.opportunities.map(card => (
                <Item key={card.id} variant="outline" icon="opportunities" title={`${card.kind} · ${card.position}`} description={`${card.country} · ${card.level} · ${card.month}`}
                  actions={<Button type="button" variant="secondary" size="small" onClick={() => setPrompt({ title: APPLY_TITLE, text: "Once your payment lands, the team puts you forward for opportunities like this one." })}>Apply</Button>} />
              ))}
            </ItemGroup>
          </>}
          {home.results.length > 0 && <>
            <h2 className="section-title ds-eyebrow">{RESULTS_LABEL}</h2>
            <ItemGroup>
              {home.results.map(card => <Item key={card.id} variant="outline" icon="trophy" title={`${card.label} · ${card.outcome}`} description={`${card.country} · ${card.level} · ${card.month}`} />)}
            </ItemGroup>
          </>}
        </Card>
      )}
      <PrimaryAction><Link className={buttonClass()} href={PAY_HREF}><ButtonIcon name="bolt" motion="zap" />{SECURE_LABEL}</Link></PrimaryAction>
      {prompt && <PaymentPromptModal title={prompt.title} onClose={() => setPrompt(null)}>{prompt.text}</PaymentPromptModal>}
    </div>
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
