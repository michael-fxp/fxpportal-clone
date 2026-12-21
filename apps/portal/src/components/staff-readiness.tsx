import { ReadinessSummary, ReviewBlock } from "@fxp/design-system";
import { activityTime } from "@/lib/activity-log";
import { READINESS_TOTAL } from "@/lib/readiness";
import type { ReadinessRowId } from "@/lib/readiness";
import type { StaffReadiness } from "@/server/staff-readiness";

/**
 * Issue #250: the player's Window ready score on the staff pages, from `readinessScore` (the player's Home number): the ring, the four rows with their state (Done, With the
 * team, To do; Locked while the work steps are not open yet), the onboard-by date and, once set, when the profile went live (business time zone). No actions: read only.
 */
export const STAFF_READINESS_TITLE = "Window readiness";
/** The rows in the team's words (the player's Home says "Your CV"). */
const ROW_LABEL: Record<ReadinessRowId, string> = { payment: "Agreement and payment", details: "Player details", cv: "CV", video: "Highlights video" };

/** The section card's summary and the card's chip: "Live" once the profile is live, else "60 of 100". */
export const staffReadinessSummary = (view: StaffReadiness) => (view.liveAt ? "Live" : `${view.readiness.score} of ${READINESS_TOTAL}`);

export function StaffReadinessSummary({ view, zone }: { view: StaffReadiness; zone?: string }) {
  return (
    <ReadinessSummary className="staff-readiness" score={view.readiness.score} total={READINESS_TOTAL} caption="Window ready"
      items={view.readiness.rows.map(row => ({ key: row.id, label: ROW_LABEL[row.id], points: row.points, state: row.state }))}
      facts={[{ label: "Onboard by", value: view.onboardBy }, { label: "Live since", value: view.liveAt ? <time dateTime={view.liveAt}>{activityTime(view.liveAt, zone)}</time> : "" }]} />
  );
}

/** `/approvals/[id]`: the summary in its own card, a `ReviewBlock` with the same head (title, status pill) as the review's other cards (issue #690). */
export function StaffReadinessCard({ view, zone }: { view: StaffReadiness; zone?: string }) {
  return (
    <ReviewBlock className="plan-readiness" title={STAFF_READINESS_TITLE} status={{ label: staffReadinessSummary(view), tone: view.liveAt ? "success" : "neutral" }}>
      <StaffReadinessSummary view={view} zone={zone} />
    </ReviewBlock>
  );
}
