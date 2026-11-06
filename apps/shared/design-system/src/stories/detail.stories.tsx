import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Avatar, Button, Card, DetailHeader, DetailHeaderMeta, EmbeddedFrame, Icon, Item, StatusBadge, Tabs, Timeline, Tooltip } from "@fxp/design-system";
import { detailActivity } from "./fixtures";

/** Plan 0068: the pieces of a detail page. Sample data only (invented names); the portal page shows real data. */
const meta = {
  title: "Detail page",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const soon = (label: string, icon: "paper-plane" | "edit", iconOnly = false) => (
  <Tooltip content="Coming soon"><Button variant="outline" disabled aria-label={iconOnly ? label : undefined}><Icon name={icon} size={18} />{!iconOnly && label}</Button></Tooltip>
);

export const Header: Story = {
  name: "DetailHeader",
  render: () => (
    <DetailHeader
      back={<a href="#players"><Icon name="arrow-left" size={18} /> Back to Players</a>}
      title="James T."
      meta={[
        <><DetailHeaderMeta>ST</DetailHeaderMeta><DetailHeaderMeta>Age 24</DetailHeaderMeta></>,
        <><DetailHeaderMeta><span aria-hidden="true">🇺🇸</span> Non-EU</DetailHeaderMeta><DetailHeaderMeta>1-Window Pathway</DetailHeaderMeta></>,
      ]}
      badges={<StatusBadge tone="success">Active</StatusBadge>}
      actions={<>{soon("Send Message", "paper-plane")}{soon("Edit", "edit", true)}</>}
    />
  ),
};

export const UnderlineTabs: Story = {
  name: "Tabs (underline)",
  render: () => {
    function Demo() {
      const [active, setActive] = useState("overview");
      const tabs = ["Overview", "Assets", "Opportunities", "Activity", "Documents", "Social Media", "Payments"].map(label => ({ label, value: label.toLowerCase().replace(" ", "-") }));
      return <Card><Tabs variant="underline" tabs={tabs} active={active} onChange={setActive} label="Player sections" /><p>Showing {active}.</p></Card>;
    }
    return <Demo />;
  },
};

export const EmbeddedFrameStory: Story = {
  name: "EmbeddedFrame",
  render: () => <Card><h2 className="section-title">A page from another site</h2><EmbeddedFrame title="Sample form" src="about:blank" /></Card>,
};

export const TimelineStory: Story = {
  name: "Timeline",
  render: () => (
    <div className="story-stack">
      <Card><h2 className="section-title">Recent Activity</h2><Timeline items={detailActivity} label="Recent activity" /></Card>
      <Card><h2 className="section-title">Empty</h2><Timeline items={[]} /></Card>
    </div>
  ),
};

export const Page: Story = {
  name: "Detail page (composed)",
  render: () => (
    <div className="story-stack">
      <DetailHeader back={<a href="#players"><Icon name="arrow-left" size={18} /> Back to Players</a>} title="James T."
        meta={[<><DetailHeaderMeta>ST</DetailHeaderMeta><DetailHeaderMeta>Age 24</DetailHeaderMeta></>]}
        actions={<>{soon("Send Message", "paper-plane")}{soon("Edit", "edit", true)}</>} />
      <Card>
        <Tabs variant="underline" tabs={[{ label: "Overview", value: "overview" }, { label: "Assets", value: "assets" }]} active="overview" label="Player sections" />
        <Item variant="muted" tone="warning" icon="clock" title="Highlights awaiting internal review" description="Please review and provide feedback." />
        <p><Avatar name="Jaden L." size="sm" /> Jaden L.</p>
        <Timeline items={detailActivity.slice(0, 3)} label="Recent activity" />
      </Card>
    </div>
  ),
};
