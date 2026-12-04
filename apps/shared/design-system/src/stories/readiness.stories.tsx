import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { CompletionScreen, ProgressRing, ReadinessPanel, ReadinessSummary, VideoCard, buttonClass } from "@fxp/design-system";

const meta = {
  title: "Player/Readiness",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** The player palette (dark, FXP gold) at phone width. */
const Phone = ({ children }: { children: ReactNode }) => <div className="ds-player-menu" data-theme="dark" style={{ maxWidth: 375, minHeight: 720, padding: 16, background: "#091418" }}>{children}</div>;

export const ScoreRing: Story = {
  name: "ProgressRing as a score",
  render: () => <Phone><ProgressRing done={60} total={100} size={208} caption="Window ready" label="Window ready, 60 of 100" /></Phone>,
};

export const Panel: Story = {
  name: "ReadinessPanel (Window ready 60)",
  render: () => (
    <Phone>
      <ReadinessPanel score={60} caption="Window ready" meta="Onboard by Fri 27 Nov" line="Hit 100 and your profile goes live to clubs."
        items={[
          { key: "payment", label: "Agreement and payment", points: 40, state: "done" },
          { key: "details", label: "Player details", points: 20, state: "done" },
          { key: "cv", label: "Your CV", points: 20, state: "current" },
          { key: "video", label: "Highlights video", points: 20, state: "team", note: "With the team" },
        ]}
        action={<a className={buttonClass()} href="#cv">Continue: Your CV</a>}>
        <VideoCard title="Your first week, from Jay" meta="Video · 1 min" />
      </ReadinessPanel>
    </Phone>
  ),
};

export const Live: Story = {
  name: "CompletionScreen (You are live)",
  render: () => (
    <CompletionScreen eyebrow="Onboarding complete" title="You are live to clubs" line="Your CV and highlights are in front of clubs for the January window."
      items={["We match you to live opportunities", "Club feedback lands in your Market tab", "Request any opportunity that fits you"]}
      action={<a className={buttonClass()} href="#home">Enter the portal</a>} />
  ),
};

const STAFF_ROWS = [
  { key: "payment", label: "Agreement and payment", points: 40, state: "done" },
  { key: "details", label: "Player details", points: 20, state: "done" },
  { key: "cv", label: "Your CV", points: 20, state: "team" },
  { key: "video", label: "Highlights video", points: 20, state: "todo" },
] as const;

/** Issue #250: the staff summary on the admin Player Detail and /approvals/[id], in the staff palette. */
export const StaffSummary: Story = {
  name: "ReadinessSummary (staff, 60)",
  render: () => <div style={{ maxWidth: 720, padding: 24 }}><ReadinessSummary score={60} caption="Window ready" items={STAFF_ROWS} facts={[{ label: "Onboard by", value: "Fri 27 Nov" }, { label: "Live since", value: "" }]} /></div>,
};

export const StaffSummaryLive: Story = {
  name: "ReadinessSummary (staff, live at 100)",
  render: () => (
    <div style={{ maxWidth: 720, padding: 24 }}>
      <ReadinessSummary score={100} caption="Window ready" items={STAFF_ROWS.map(row => ({ ...row, state: "done" as const }))} facts={[{ label: "Onboard by", value: "Fri 27 Nov" }, { label: "Live since", value: "02/12/2026 14:05" }]} />
    </div>
  ),
};
