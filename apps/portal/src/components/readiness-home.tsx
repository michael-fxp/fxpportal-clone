import { Alert, ButtonIcon, CompletionScreen, ReadinessPanel, VideoCard, buttonClass } from "@fxp/design-system";
import type { ReadinessRowState } from "@fxp/design-system";
import { LIVE_LINES, LIVE_UNPAID_LINE, READINESS_TOTAL, liveLine } from "@/lib/readiness";
import type { Readiness, ReadinessState } from "@/lib/readiness";
import type { ReadinessPlan } from "@/server/readiness";
import type { OnboardCountdown } from "@/server/onboard-by";
import { ONBOARDING_OVERDUE, ONBOARDING_PAUSED_LINE } from "@/lib/onboard-by";

const HOME = "/player/home";
const NOTE: Partial<Record<ReadinessState, string>> = { team: "With the team" };

/**
 * The new-flow player's Home (issue #227, pack screen 04): "Onboard by", the Window ready ring, the line, the four rows with their points, the first-week video card and
 * "Continue: <next row>", which opens that row's wizard step (`?step=`). At 100 the button goes and the line says the profile is live.
 * Issue #276: a paid player's countdown joins the meta line ("Onboard by Fri 27 Nov · 5 days left to onboard", "Last day to onboard", "Onboarding overdue"); once overdue, a notice
 * says opportunities are paused until onboarding is complete.
 */
export function ReadinessHomeView({ readiness, plan, countdown }: { readiness: Readiness; plan: ReadinessPlan | null; countdown?: OnboardCountdown | null }) {
  const next = readiness.next, live = readiness.score >= READINESS_TOTAL;
  const items = readiness.rows.map(row => {
    const state: ReadinessRowState = row.state === "done" ? "done" : row === next && row.state === "todo" ? "current" : row.state;
    return { key: row.id, label: row.title, points: row.points, state, note: NOTE[row.state] };
  });
  const by = plan?.onboardBy ? `Onboard by ${plan.onboardBy}` : "";
  const meta = !live && countdown ? [by, countdown.text].filter(Boolean).join(" · ") : by || undefined;
  return (
    <ReadinessPanel score={readiness.score} total={READINESS_TOTAL} caption="Window ready" meta={meta} metaTone={!live && countdown ? "urgent" : undefined}
      line={live ? "Your profile is live to clubs." : "Hit 100 and your profile goes live to clubs."} items={items}
      action={!live && next && <a className={buttonClass()} href={`${HOME}?step=${next.step}`}><ButtonIcon name="arrow-circle-right" motion="nudge" />Continue: {next.title}</a>}>
      {!live && countdown?.overdue && <Alert tone="warning" title={ONBOARDING_OVERDUE}>{ONBOARDING_PAUSED_LINE}</Alert>}
      <VideoCard title="Your first week, from Jay" meta="Video · 1 min" src={plan?.firstWeekVideoUrl} placeholder="Coming soon from the team" />
    </ReadinessPanel>
  );
}

/** Pack screen 07, once (decision 3): "Onboarding complete / You are live to clubs", the window line, the three lines and "Enter the portal" to Home. A split not fully paid adds one line (decision 4). */
export function YouAreLiveView({ plan }: { plan: ReadinessPlan | null }) {
  return (
    <CompletionScreen eyebrow="Onboarding complete" eyebrowTone="positive" title="You are live to clubs" line={liveLine(plan?.window ?? null)} note={plan && !plan.fullyPaid ? LIVE_UNPAID_LINE : undefined}
      items={LIVE_LINES} action={<a className={buttonClass()} href={HOME}><ButtonIcon name="door-open" motion="nudge" />Enter the portal</a>} />
  );
}
