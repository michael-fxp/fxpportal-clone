import { Alert, ButtonIcon, CompletionScreen, DeadlineRow, ReadinessPanel, VideoCard, buttonClass } from "@fxp/design-system";
import type { ReadinessRowItem } from "@fxp/design-system";
import { LIVE_LINES, LIVE_UNPAID_LINE, READINESS_TOTAL, liveLine } from "@/lib/readiness";
import type { Readiness } from "@/lib/readiness";
import type { HomeWelcomeVideo } from "@/lib/player-tasks";
import type { ReactNode } from "react";
import type { ReadinessPlan } from "@/server/readiness";
import type { OnboardCountdown } from "@/server/onboard-by";
import { ONBOARDING_OVERDUE, ONBOARDING_PAUSED_LINE } from "@/lib/onboard-by";
import { WelcomeVideoCard } from "./welcome-video";
import { PayRestCard } from "./pay-rest-card";
import type { PayRest } from "@/server/pay-early";

const HOME = "/player/home";

/** Screen 04: a readiness row as the checklist shows it: the next row to act on is `current` (gold); a row with the team says so under its label. */
export function readinessItems(readiness: Readiness): ReadinessRowItem[] {
  return readiness.rows.map(row => ({ key: row.id, label: row.title, points: row.points,
    state: row.state === "done" ? "done" : row.id === readiness.next?.id ? "current" : row.state, ...(row.state === "team" ? { note: "With the team" } : {}) }));
}

/**
 * The new-flow player's Home (issue #227), screen 04 Readiness of the proposal screens: the logo with the red "Onboard by" pill (issue #276: the countdown joins it: "Onboard by
 * Fri 27 Nov · 5 days left to onboard", "Last day to onboard", "Onboarding overdue"), the 220px Window ready ring, the line, the four rows with their points (the next one in
 * gold), the first-week video card and "Continue: <next row>", which opens that row's wizard step (`?step=`), pinned at the bottom. At 100 the button goes and the line says
 * the profile is live. Screens 01 to 06 have no journey tracker (the lean frame), so the rows are the screen's one step list again. Once overdue, a notice says opportunities
 * are paused until onboarding is complete.
 */
export function ReadinessHomeView({ readiness, plan, countdown, welcomeVideo = null, shortlist, payRest = null }: { readiness: Readiness; plan: ReadinessPlan | null; countdown?: OnboardCountdown | null; welcomeVideo?: HomeWelcomeVideo | null; /** Issue #769: the Shortlist cards. */ shortlist?: ReactNode; payRest?: PayRest | null }) {
  const next = readiness.next, live = readiness.score >= READINESS_TOTAL;
  const by = plan?.onboardBy ? `Onboard by ${plan.onboardBy}` : "";
  const meta = !live && countdown ? [by, countdown.text].filter(Boolean).join(" · ") : by || undefined;
  return (
    <div className="readiness-home">
      <DeadlineRow deadline={meta} tone={!live && (countdown || by) ? "urgent" : "quiet"} />
      <WelcomeVideoCard video={welcomeVideo} />
      <PayRestCard pay={payRest} />
      {shortlist}
      <ReadinessPanel score={readiness.score} total={READINESS_TOTAL} caption="Window ready" ringSize={220}
        line={live ? "Your profile is live to clubs." : "Hit 100 and your profile goes live to clubs."} items={readinessItems(readiness)}
        action={!live && next && <a className={buttonClass()} href={`${HOME}?step=${next.step}`}><ButtonIcon name="arrow-circle-right" motion="nudge" />Continue: {next.title}</a>}>
        {!live && countdown?.overdue && <Alert tone="warning" title={ONBOARDING_OVERDUE}>{ONBOARDING_PAUSED_LINE}</Alert>}
        <VideoCard title="Your first week, from Jay" meta="Video · 1 min" src={plan?.firstWeekVideoUrl} placeholder="Coming soon from the team" />
      </ReadinessPanel>
    </div>
  );
}

/** Pack screen 07, once (decision 3): "Onboarding complete / You are live to clubs", the window line, the three lines and "Enter the portal" to Home. A split not fully paid adds one line (decision 4). */
export function YouAreLiveView({ plan }: { plan: ReadinessPlan | null }) {
  return (
    <CompletionScreen eyebrow="Onboarding complete" eyebrowTone="positive" title="You are live to clubs" line={liveLine(plan?.window ?? null)} note={plan && !plan.fullyPaid ? LIVE_UNPAID_LINE : undefined}
      items={LIVE_LINES} action={<a className={buttonClass()} href={HOME}><ButtonIcon name="door-open" motion="nudge" />Enter the portal</a>} />
  );
}
