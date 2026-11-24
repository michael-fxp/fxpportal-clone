"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BlurredPreview, Button, Card, Item, ItemGroup, LockedTile, LockedTiles, Logo, Modal, PrimaryAction, buttonClass } from "@fxp/design-system";
import type { IconName } from "@fxp/design-system";
import { OPPORTUNITIES_LABEL } from "@/lib/opportunities";
import { RESULTS_LABEL } from "@/lib/results";
import { playerDate } from "@/lib/dates";
import type { DraftCv, UnpaidHome } from "@/server/unpaid-home";
import { WelcomeVideo } from "./welcome-video";

/** Where the payment wizard opens: step 1 on Home, inside the shell (issue #179). */
export const PAY_HREF = "/player/home?step=onboarding";
export const PAY_LABEL = "Complete your payment";
export const LOCKED_TITLE = "Unlocks when your payment lands";
export const APPLY_TITLE = "Complete your payment to apply";
export const CV_LOCKED = "Goes live to clubs when your payment lands";

/** The journey a payment unlocks: one line each. */
export const LOCKED_JOURNEY: readonly { id: string; icon: IconName; title: string; line: string }[] = [
  { id: "cv", icon: "file-doc", title: "CV", line: "Your FXP CV, made with the team and sent to clubs." },
  { id: "video", icon: "film", title: "Highlight video", line: "An editor cuts your footage into a highlight video." },
  { id: "shortlist", icon: "star", title: "Shortlist", line: "The clubs and agents interested in you." },
  { id: "opportunities", icon: "opportunities", title: "Opportunities", line: "Trials and signings that match your profile." },
  { id: "checkins", icon: "calendar", title: "Check-ins", line: "Regular calls with the team on your progress." },
];

/**
 * The one modal of the unpaid Home (issue #179): a locked feature or Apply says what the payment unlocks, with the pay button. Reused for every prompt.
 */
export function PaymentPromptModal({ title, children, onClose }: { title: string; children?: ReactNode; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={title} description={children}
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Not now</Button><Link className={buttonClass()} href={PAY_HREF} onClick={onClose}>{PAY_LABEL}</Link></>} />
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

/** The five blocks, in order, and the payment as the main button. The last block holds the recent opportunities and FXP players' results (issue #184); it shows when either has entries. Markup only: the page passes the data, the tests render it. */
export function UnpaidHomeView({ home }: { home: UnpaidHome }) {
  const [prompt, setPrompt] = useState<{ title: string; text: string } | null>(null);
  const countdown = home.countdown;
  return (
    <div className="admin-grid unpaid-home">
      <h1 className="sr-only">Home</h1>
      <Card className="fxp-stack"><h2 className="section-title">Welcome to FUTXPERFORM</h2><WelcomeVideo url={home.videoUrl} /></Card>
      <Card className="fxp-stack">
        <h2 className="section-title">Transfer window</h2>
        <Item icon="clock" tone="info" title={countdown.text}
          description={countdown.date ? `${countdown.date.label} ${countdown.date.about ? "about " : ""}${playerDate(countdown.date.on)}` : undefined} />
      </Card>
      <Card className="fxp-stack">
        <h2 className="section-title">Your journey</h2>
        <LockedTiles label="Locked until your payment lands">
          {LOCKED_JOURNEY.map(item => <LockedTile key={item.id} icon={item.icon} title={item.title} line={item.line} onOpen={() => setPrompt({ title: LOCKED_TITLE, text: `${item.title}: ${item.line}` })} />)}
        </LockedTiles>
      </Card>
      <Card className="fxp-stack"><h2 className="section-title">Your CV draft</h2><DraftCvPreview cv={home.cv} /></Card>
      {(home.opportunities.length > 0 || home.results.length > 0) && (
        <Card className="fxp-stack">
          {home.opportunities.length > 0 && <>
            <h2 className="section-title">{OPPORTUNITIES_LABEL}</h2>
            <ItemGroup>
              {home.opportunities.map(card => (
                <Item key={card.id} variant="outline" icon="opportunities" title={`${card.kind} · ${card.position}`} description={`${card.country} · ${card.level} · ${card.month}`}
                  actions={<Button type="button" variant="secondary" size="small" onClick={() => setPrompt({ title: APPLY_TITLE, text: "Once your payment lands, the team puts you forward for opportunities like this one." })}>Apply</Button>} />
              ))}
            </ItemGroup>
          </>}
          {home.results.length > 0 && <>
            <h2 className="section-title">{RESULTS_LABEL}</h2>
            <ItemGroup>
              {home.results.map(card => <Item key={card.id} variant="outline" icon="trophy" title={`${card.label} · ${card.outcome}`} description={`${card.country} · ${card.level} · ${card.month}`} />)}
            </ItemGroup>
          </>}
        </Card>
      )}
      <PrimaryAction><Link className={buttonClass()} href={PAY_HREF}>{PAY_LABEL}</Link></PrimaryAction>
      {prompt && <PaymentPromptModal title={prompt.title} onClose={() => setPrompt(null)}>{prompt.text}</PaymentPromptModal>}
    </div>
  );
}

/**
 * The gate's body (issue #179): the unpaid Home, or the payment wizard when the address asks for step 1 (`?step=onboarding`). Both are rendered by the layout; this picks one,
 * since a layout does not see the address. Any other page is replaced with Home, every other page being locked until the payment is sent.
 */
export function UnpaidGate({ home, payment }: { home: ReactNode; payment: ReactNode }) {
  const pathname = usePathname(), router = useRouter(), params = useSearchParams();
  useEffect(() => { if (pathname !== "/player/home") router.replace("/player/home"); }, [pathname, router]);
  return params.get("step") === "onboarding" ? payment : home;
}
