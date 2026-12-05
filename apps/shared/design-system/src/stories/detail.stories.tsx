import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { AttachedTabPanel, Avatar, Button, buttonClass, Card, DetailColumns, DetailHeader, DetailHeaderAction, DetailHeaderContact, DetailHeaderDot, DetailHeaderMeta, EmbeddedFrame, Icon, Item, NextActionCard, ProgressStepsPopover, ReceiptSlip, SectionCard, SectionCards, StatusBadge, Tabs, Timeline, ToneChip, Tooltip } from "@fxp/design-system";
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
  <Tooltip content="Coming soon"><Button variant="secondary" disabled aria-label={iconOnly ? label : undefined} icon={icon}>{!iconOnly && label}</Button></Tooltip>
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

const pathway = [
  { title: "Onboarding", description: "Registered" }, { title: "Payment", description: "Waiting for receipt" }, { title: "CV Upload", description: "Locked until payment" },
  { title: "Video Highlights", description: "Locked until payment" }, { title: "Shortlist", description: "Coming soon" }, { title: "Opportunities", description: "Coming soon" },
];

/** Issue #413: the progress chip beside the name in the card header; hover, focus or click opens the list of every step. Escape or a click outside closes it. */
export const ProgressStepsPopoverStory: Story = {
  name: "ProgressStepsPopover",
  render: () => (
    <div className="story-stack">
      <DetailHeader variant="card" actionsEnd title="James T." titleAside={<ProgressStepsPopover steps={pathway} current={1} />}
        meta={[<DetailHeaderMeta key="meta">1-Window Pathway · GHL contact</DetailHeaderMeta>]} badges={<StatusBadge tone="success">Active</StatusBadge>} />
      <div className="story-row">
        <ProgressStepsPopover steps={pathway} current={0} label="Just started" />
        <ProgressStepsPopover steps={pathway.map((step, index) => index === 1 ? { ...step, description: "Link expired: resend" } : step)} current={1} error label="Needs attention" />
        <ProgressStepsPopover steps={pathway} current={6} label="Complete" />
      </div>
    </div>
  ),
};

/**
 * Issue #414: the card header of the Player Detail mockup: a warning dot before "Not in GHL" on the meta line, icon-only Message and Edit with tooltips (Message off, with why),
 * Sync with GHL outlined with its words, then the full-width Next Action banner under it. Narrow the canvas below 768px to see the banner stack.
 */
export const DetailHeaderIconActions: Story = {
  name: "DetailHeader, icon actions and Next Action banner",
  render: () => (
    <div className="story-stack">
      <DetailHeader variant="card" actionsEnd title="James T." titleAside={<ProgressStepsPopover steps={pathway} current={1} />}
        meta={[<DetailHeaderMeta key="meta"><span className="ds-detail-header__value">1-Window Pathway · Portal registration · <DetailHeaderDot tone="warning" />Not in GHL · Player ID 00350</span></DetailHeaderMeta>]}
        badges={<StatusBadge tone="success">Active</StatusBadge>}
        actions={<><DetailHeaderAction label="Message" icon="paper-plane" tooltip="The player has no portal account yet" disabled /><DetailHeaderAction label="Edit" icon="edit" /><Button type="button" variant="secondary" size="small" icon="refresh">Sync with GHL</Button></>}
        actionsNote="Read live from GHL" />
      <NextActionCard variant="banner" title="Awaiting payment" description="Send the payment link from Approvals." action={<a className={buttonClass()} href="#approvals">Open in Approvals <Icon name="arrow-right" size={18} /></a>} locked="Locked until payment & onboarding complete." />
    </div>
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
      <Card><h2 className="section-title">With actor and link</h2><Timeline label="Activity log" items={[
        { id: "cv", title: "CV moved to Approved", date: "18/11/2026 20:30", dateTime: "2026-11-18T12:30:00.000Z", time: "2h ago", tone: "success", actor: "Kim Admin", href: "#cv" },
        { id: "up", title: "CV uploaded", date: "18/11/2026 20:00", dateTime: "2026-11-18T12:00:00.000Z", time: "3h ago", tone: "info", actor: "Player" },
      ]} /></Card>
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

/** Plan 0080: an h2 title and a contact line, for a page with its own h1. Sample data only; try a narrow width. */
export const HeaderContact: Story = {
  name: "DetailHeader, contact",
  render: () => <DetailHeader titleAs="h2" title="Qa Layout Check" meta={[<DetailHeaderContact email="a.very.long.player.email.address@example.test" phone="+1 202 555 0143" />]} />,
};

/** Plans 0079 and 0080: a payment history as a plain card, flat inside another Card. Sample data only. Try it in both themes and at a narrow width. */
export const Receipt: Story = {
  name: "ReceiptSlip",
  render: () => (
    <Card>
      <ReceiptSlip title="Payment history"
        total={{ label: "Remaining balance", value: "USD 700", note: "USD 500 once reported payments are verified" }}
        lines={[
          { id: "1", date: "Oct 19, 2026", entry: "Payment", note: "Bank transfer, first half", amount: "USD 500", amountTone: "credit", status: <StatusBadge tone="success">Verified</StatusBadge> },
          { id: "2", date: "Oct 20, 2026", entry: "Payment", amount: "USD 200", amountTone: "void", status: <StatusBadge>Reversed</StatusBadge> },
          { id: "3", date: "Oct 21, 2026", entry: "Reversal", note: "Entered by mistake", amount: "USD 200", amountTone: "debit" },
          { id: "4", date: "Oct 22, 2026", entry: "Price correction", note: "The program was upgraded", amount: "USD 1,000 to USD 1,200" },
          { id: "5", date: "Oct 23, 2026", entry: "Player paid by payment link, receipt uploaded", status: <StatusBadge tone="warning">Needs verification</StatusBadge> },
          { id: "6", date: "Oct 24, 2026", entry: "Payment", amount: "USD 500", amountTone: "credit", status: <StatusBadge tone="warning">Provisional</StatusBadge>, action: <Button size="small" variant="secondary" icon="check-circle">Verify</Button> },
        ]} />
    </Card>
  ),
};

export const ReceiptEmpty: Story = {
  name: "ReceiptSlip, empty",
  render: () => <Card><ReceiptSlip title="Payment history" emptyText="No payments recorded yet." lines={[]} total={{ label: "Remaining balance", value: "USD 1,200" }} /></Card>,
};

export const ReceiptSlipDetails: Story = {
  name: "ReceiptSlip, details",
  render: () => (
    <ReceiptSlip title="Program and payment" total={{ label: "Remaining balance", value: "USD 700" }}
      details={[
        { label: "Program", value: "Single Window" },
        { label: "Payment plan", value: "Split" },
        { label: "Total program price", value: "USD 1,200", figure: true },
        { label: "Amount paid so far", value: "USD 500", figure: true },
      ]} />
  ),
};

export const ReceiptSlipDetailsNoTotal: Story = {
  name: "ReceiptSlip, details with no total",
  render: () => <ReceiptSlip title="Program and payment" details={[{ label: "Program", value: "Single Window" }, { label: "Payment plan", value: "Full Payment" }]} />,
};

export const DetailsBesideReceipt: Story = {
  name: "DetailColumns",
  render: () => (
    <DetailColumns aside={<ReceiptSlip title="Program and payment" total={{ label: "Remaining balance", value: "USD 700" }}
      details={[{ label: "Program", value: "Single Window" }, { label: "Total program price", value: "USD 1,200", figure: true }, { label: "Amount paid so far", value: "USD 500", figure: true }]} />}>
      <Card><h2 className="section-title">Player</h2><p className="muted">The details stay on the left, and the columns stack when two no longer fit.</p></Card>
    </DetailColumns>
  ),
};

/**
 * Issue #394: section cards beside the Next Action card, as on a staff player page. Sample data only (invented names). The open cards are held above the tabs,
 * so a card closed on one tab is still closed after a trip to another tab and back. Try Enter and Space on a header, both themes and a narrow width.
 */
export const SectionCardsStory: Story = {
  name: "SectionCards with NextActionCard",
  render: () => {
    function Demo() {
      const [tab, setTab] = useState("overview"), [closed, setClosed] = useState<string[]>([]);
      const keys = tab === "overview" ? ["profile", "info", "activity"] : ["assets"];
      return (
        <div className="story-stack">
          <Tabs variant="underline" tabs={[{ label: "Overview", value: "overview" }, { label: "Assets", value: "assets" }]} active={tab} onChange={setTab} label="Player sections" />
          <DetailColumns aside={<NextActionCard title="Awaiting payment" description="Payment link is sent from Approvals." action={<a className={buttonClass()} href="#approvals">Open in Approvals <Icon name="arrow-right" size={18} /></a>} locked="Locked until payment & onboarding complete." />}>
            <SectionCards value={keys.filter(key => !closed.includes(key))} onValueChange={open => setClosed([...closed.filter(key => !keys.includes(key)), ...keys.filter(key => !open.includes(key))])}>
              {tab === "overview" ? <>
                <SectionCard value="profile" title="Profile & Status" summary="Stage 1 of 5: Profile not live" description="The player's status stage and what clubs can see."><p className="muted">The stage control goes here.</p></SectionCard>
                <SectionCard value="info" title="Player Information" description="Details from GHL and the portal registration."><p>Date of Birth: Feb 14, 2002 (24)</p></SectionCard>
                <SectionCard value="activity" title="Recent Activity" summary="5 entries" description="Latest portal, WhatsApp, and onboarding events."><Timeline items={detailActivity.slice(0, 3)} label="Recent activity" /></SectionCard>
              </> : <SectionCard value="assets" title="Assets" description="CV, highlight video and Transfermarkt links."><p className="muted">Links go here.</p></SectionCard>}
            </SectionCards>
          </DetailColumns>
        </div>
      );
    }
    return <Demo />;
  },
};

export const NextActionCardStory: Story = {
  name: "NextActionCard",
  render: () => (
    <div className="story-stack">
      <NextActionCard title="Awaiting payment" description="Payment link is sent from Approvals." action={<a className={buttonClass()} href="#approvals">Open in Approvals <Icon name="arrow-right" size={18} /></a>} />
      <NextActionCard title="Registration awaiting approval" description="Review the registration and the payment receipt." action={<Button>Review in Approvals</Button>} locked="Locked until payment & onboarding complete." />
      <NextActionCard done title="No pending action" description="Nothing needs your attention for this player." />
      {/* Issue #414: the banner, full width under a page header; the action sits on the right from 768px and under the text below it. */}
      <NextActionCard variant="banner" title="Awaiting payment" description="Send the payment link from Approvals." action={<a className={buttonClass()} href="#approvals">Open in Approvals <Icon name="arrow-right" size={18} /></a>} />
      <NextActionCard variant="banner" title="Registration awaiting approval" description="Review the registration and the payment receipt." action={<Button>Review in Approvals</Button>} locked="Locked until payment & onboarding complete." />
      <NextActionCard variant="banner" done title="No pending action" description="Nothing needs your attention for this player." />
    </div>
  ),
};

export const SectionCardBadgesStory: Story = {
  name: "SectionCard with header badges",
  render: () => (
    <SectionCards defaultValue={["welcome-pack"]}>
      <SectionCard value="welcome-pack" title="Welcome Pack" badge={<ToneChip tone="gold">Not uploaded</ToneChip>} description="PDF attached to welcome emails after Funds received.">
        <p className="muted">Upload a PDF version here.</p>
      </SectionCard>
      <SectionCard value="ghl-sync" title="GHL sync" badge={<StatusBadge tone="neutral">OFF</StatusBadge>} description="Staging only. Auto-disables after 60 min.">
        <p className="muted">Sync toggle controls go here.</p>
      </SectionCard>
      <SectionCard value="sessions" title="Sign in Sessions" badge={<ToneChip tone="neutral" mono>0 attempts</ToneChip>} description="Recent portal sign-in attempts and IP logs.">
        <p className="muted">Session table goes here.</p>
      </SectionCard>
    </SectionCards>
  ),
};

export const AttachedTabPanelStory: Story = {
  name: "AttachedTabPanel",
  render: () => {
    function Demo() {
      const [active, setActive] = useState("EUR");
      const configured = new Set(["EUR", "USD"]);
      const tabs = ["EUR (SEPA)", "EUR (SWIFT)", "GBP", "USD", "CAD", "AUD"].map((label, index) => {
        const value = index === 0 ? "EUR" : index === 1 ? "EUR:swift" : label;
        return { value, label, indicated: configured.has(value), indicatorLabel: configured.has(value) ? "configured" : undefined };
      });
      return (
        <Card>
          <AttachedTabPanel tabs={tabs} active={active} onChange={setActive} label="Bank account currency" mono>
            <div className="story-row" style={{ justifyContent: "space-between" }}>
              <strong>Bank account details ({active})</strong>
              <ToneChip tone={configured.has(active) ? "success" : "neutral"}>{configured.has(active) ? "Configured" : "Not configured"}</ToneChip>
            </div>
            <p className="muted">Editing receiving account fields for {active}.</p>
          </AttachedTabPanel>
        </Card>
      );
    }
    return <Demo />;
  },
};
