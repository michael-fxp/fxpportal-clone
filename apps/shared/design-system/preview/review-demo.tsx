import { DecisionHistory, ReviewSections, StatusBadge, type DecisionItem, type IconName, type ReviewSection, type StatusTone } from "@fxp/design-system";

const badges: { tone: StatusTone; label: string; icon?: IconName }[] = [
  { tone: "neutral", label: "Not started" },
  { tone: "info", label: "In review", icon: "clock" },
  { tone: "success", label: "Approved", icon: "check-circle" },
  { tone: "warning", label: "Changes requested", icon: "warning" },
  { tone: "danger", label: "Rejected", icon: "x-circle" },
];

const sections: ReviewSection[] = [
  { title: "Player details", rows: [
    { label: "Full name", value: "Jane Smith" },
    { label: "Date of birth", value: "14 March 2009" },
    { label: "Primary position", value: "Centre back" },
  ] },
  { title: "Contact", rows: [
    { label: "Email", value: "jane@example.com" },
    { label: "Emergency contact", value: "" },
    { label: "Phone", value: undefined },
  ] },
];

const decisions: DecisionItem[] = [
  { id: "approved", title: "Approved", meta: "Jane Smith · 22 Oct 2026, 10:15", tone: "success" },
  { id: "changes", title: "Changes requested", meta: "Sam Lee · 21 Oct 2026, 16:40", tone: "warning", reason: "Please upload a current birth certificate.\nThe photo of the passport is too dark to read." },
  { id: "rejected", title: "Rejected", meta: "Sam Lee · 20 Oct 2026, 09:05", tone: "danger", reason: "Outside the age range for this programme." },
];

/** Status badges for each tone, review sections (one row is empty and shows "Not given") and the decision timeline, newest first. */
export function ReviewDemo() {
  return (
    <div style={{ display: "grid", gap: 24 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {badges.map(badge => <StatusBadge key={badge.tone} tone={badge.tone} icon={badge.icon}>{badge.label}</StatusBadge>)}
      </div>
      <ReviewSections sections={sections} />
      <DecisionHistory items={decisions} />
    </div>
  );
}
