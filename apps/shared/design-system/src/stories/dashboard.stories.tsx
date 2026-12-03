import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { AttentionTable, BarList, BreakdownCard, ButtonIcon, CardGrid, DashboardColumns, DashboardHeader, KpiCard, KpiRow, Metric, MetricGroup, Panel, PathwayStrip, PriorityDot, PromoArtwork, PromoCard, ProjectCard, StatCard, StatGrid, StatusChip, Button, buttonClass } from "@fxp/design-system";
import { people } from "./fixtures";

const meta = {
  title: "Dashboard/Cards and metrics",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Header: Story = {
  name: "DashboardHeader",
  render: () => <DashboardHeader eyebrow="Overview" title="Good morning, Jordan" subtitle="Here is what changed this week." aside={<Button variant="secondary" size="small">Export</Button>} />,
};

export const Kpis: Story = {
  name: "KpiCard and KpiRow",
  render: () => (
    <KpiRow>
      <KpiCard label="Active players" value="1,284" icon="players" delta={{ value: "12%", direction: "up" }} tone="accent" />
      <KpiCard label="Open requests" value="36" icon="requests" delta={{ value: "4%", direction: "down" }} />
      <KpiCard label="Revenue" value="$82.4k" icon="chart-line" href="#revenue" />
    </KpiRow>
  ),
};

export const StatCards: Story = {
  name: "StatGrid, StatCard and Metric",
  render: () => (
    <StatGrid>
      <StatCard title="Players" value={1284} icon="players" rows={[{ value: 36, label: "New this month" }, { value: 9, label: "Pending" }]} />
      <StatCard title="Assets" value={412} icon="assets" comingSoon />
      <StatCard title="Partners" value={18} icon="partners" href="#partners" />
    </StatGrid>
  ),
};

export const StatCardsWithCaption: Story = {
  name: "StatCard with caption, four across",
  render: () => (
    <StatGrid columns={4}>
      <StatCard title="Registrations" value={24} caption="Submitted players" icon="players" href="#all" />
      <StatCard title="Pending Approval" value={5} caption="Awaiting admin" icon="clock" href="#pending" />
      <StatCard title="Approved" value={17} caption="Approved registrations" icon="check-circle" href="#approved" />
      <StatCard title="Needs Changes" value={2} caption="Require corrections" icon="warning" />
    </StatGrid>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Awaiting admin")).toBeInTheDocument();
    await expect(canvas.getByText("Require corrections")).toBeInTheDocument();
  },
};

export const PanelAndLists: Story = {
  name: "Panel, BarList, Metric and chips",
  render: () => (
    <CardGrid min={300}>
      <Panel title="Sources" action={<Button variant="clear" size="small">View all</Button>}>
        <BarList label="Sources by enquiries" items={[{ label: "Website", value: 120, tone: "gold" }, { label: "Referrals", value: 64 }, { label: "Social", value: 28 }]} />
      </Panel>
      <Panel title="Summary">
        <MetricGroup>
          <Metric value="72%" label="Profiles complete" change={{ value: "5 pts", direction: "up" }} />
          <Metric value="14" label="Awaiting review" change={{ value: "2", direction: "down" }} />
        </MetricGroup>
        <p className="story-row">
          <PriorityDot tone="red" label="High" /> <StatusChip tone="green">Verified</StatusChip> <StatusChip tone="amber">Waiting</StatusChip> <StatusChip>Archived</StatusChip>
        </p>
      </Panel>
      <Panel title="Coming soon" comingSoon>
        <p>This panel is a placeholder for a feature that is not built yet.</p>
      </Panel>
    </CardGrid>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: "High priority" })).toBeInTheDocument();
  },
};

export const Projects: Story = {
  name: "ProjectCard",
  render: () => (
    <CardGrid min={280}>
      <ProjectCard title="Spring trials" icon="calendar" dueDate="Due 14 Mar" team={people.slice(0, 3)} progress={62} completed={5} total={8} status={{ label: "On track", tone: "green" }} />
      <ProjectCard title="Kit order" icon="assets" dueDate="Due 2 Apr" team={people.slice(1)} progress={20} completed={1} total={5} status={{ label: "At risk", tone: "red" }} />
    </CardGrid>
  ),
};

export const Promo: Story = {
  name: "PromoCard and artwork",
  render: () => (
    <div className="story-grid">
      <PromoCard title="Invite your squad" text="Send an invitation to add teammates to this project." illustration={<PromoArtwork />} actions={<Button size="small">Send invite</Button>} />
      <PromoCard title="Text only" text="A promo card without artwork keeps its layout." actions={<Button variant="secondary" size="small">Learn more</Button>} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Send invite" }));
  },
};


/* Issue #390: the staff Dashboard of the Stitch layout, built from these pieces. */

export const StaffStatRow: Story = {
  name: "Staff stat row with a locked card",
  render: () => (
    <>
      <DashboardHeader title="Dashboard" subtitle="Players, assets, and approvals." aside={<a className={buttonClass()} href="#onboard"><ButtonIcon name="user-plus" />Onboard player</a>} />
      <StatGrid columns={4}>
        <StatCard title="Payment tasks" icon="hand-coins" value="" locked="For funds reviewers only" />
        <StatCard title="Messages" icon="messages" value={3} caption="3 unread" note="Coming soon: urgent messages." href="#messages" />
        <StatCard title="Opportunities" icon="opportunities" value={12} caption="2 in review · 4 closed" href="#opportunities" />
        <StatCard title="Partners" icon="partners" value={6} caption="9 assigned · 1 to decide" href="#partners" />
      </StatGrid>
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const locked = canvas.getByRole("article", { name: "Payment tasks, for funds reviewers only" });
    await expect(locked).toBeInTheDocument();
    await expect(within(locked).queryByRole("link")).toBeNull();
    await expect(canvas.getByRole("link", { name: "Onboard player" })).toHaveAttribute("href", "#onboard");
  },
};

export const Breakdowns: Story = {
  name: "BreakdownCard",
  render: () => (
    <StatGrid>
      <BreakdownCard title="Players" icon="players" total={42} totalLabel="Total" href="#players" totalLinkLabel="42 players" rows={[
        { value: 30, label: "Active", tone: "green", href: "#active", linkLabel: "30 active players" }, { value: 4, label: "Paused", tone: "amber" },
        { value: 2, label: "Completed", tone: "blue" }, { value: 6, label: "Onboarding", tone: "gray" },
      ]} />
      <BreakdownCard title="Assets" icon="assets" total={7} totalLabel="For review" rows={[
        { value: 3, label: "CVs", tone: "green" }, { value: 2, label: "Videos", tone: "amber" }, { value: 1, label: "Editing queue", tone: "blue" },
        { value: 0, label: "Broken videos", tone: "red" }, { value: 1, label: "Extra clips", tone: "gray" },
      ]} />
      <BreakdownCard title="Requests" icon="requests" total={0} totalLabel="None waiting" rows={[{ value: 0, label: "New", tone: "red" }, { value: 0, label: "Awaiting club", tone: "amber" }, { value: 0, label: "Awaiting player", tone: "blue" }]} />
    </StatGrid>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: "30 active players" })).toHaveAttribute("href", "#active");
    await expect(canvas.getByText("None waiting")).toBeInTheDocument();
  },
};

export const PathwayAndActivity: Story = {
  name: "PathwayStrip and MetricGroup rows",
  render: () => (
    <DashboardColumns>
      <Panel title="Player Pathway">
        <PathwayStrip label="Players at each pathway stage" stages={[
          { label: "Profile live", soon: true }, { label: "Presented", value: 14, href: "#presented", linkLabel: "14 players at Presented" },
          { label: "In talks", value: 6, tone: "gold" }, { label: "Offer", value: 2, tone: "gold" }, { label: "Signed", value: 1, tone: "gold" },
        ]} />
      </Panel>
      <Panel title="Activity" action={<span className="muted">Last 30 days</span>}>
        <MetricGroup layout="rows">
          <Metric value={8} label="Opportunities" change={{ value: "33%", direction: "up" }} />
          <Metric value={3} label="Requests" change={{ value: "No change", direction: "neutral" }} />
          <Metric value={5} label="Stage changes" change={{ value: "20%", direction: "down" }} />
        </MetricGroup>
      </Panel>
    </DashboardColumns>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("list", { name: "Players at each pathway stage" })).toBeInTheDocument();
    await expect(canvas.getByText("Soon")).toBeInTheDocument();
  },
};

export const NeedsAttention: Story = {
  name: "AttentionTable with a count badge",
  render: () => (
    <Panel title="Needs Attention" count={2} action={<a className={buttonClass({ variant: "clear", size: "small" })} href="#all">View all</a>}>
      <AttentionTable rows={[
        { id: "1", priority: { tone: "red", label: "High" }, item: "Jordan Ellis", type: "Check-in", status: { label: "Final notice due", tone: "red" }, action: { label: "Open", href: "#checkins", detail: "check-in, Jordan Ellis" } },
        { id: "2", priority: { tone: "amber", label: "Normal" }, item: "Maya Chen", type: "Approval", status: { label: "Pending review", tone: "amber" }, action: { label: "Review", href: "#approvals", detail: "approval, Maya Chen" } },
      ]} />
    </Panel>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: "Needs Attention 2 items" })).toBeInTheDocument();
    await expect(canvas.getByRole("link", { name: "Review: approval, Maya Chen" })).toHaveAttribute("href", "#approvals");
  },
};
