import { useState } from "react";
import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AttentionButton, IssuesChip, IssuesList, PositionChips, RecordDataTable, Tabs, ToneChip } from "@fxp/design-system";
import type { ChipTone, DataTableColumn, IssueItem } from "@fxp/design-system";

/**
 * Issue #356: the Players table mockup restyle. Light and Dark come from the toolbar; the `frame` control shows the same pieces inside the player theme.
 * The chips use one tone set (`ToneChip`), the Issues cell opens a popover of fixes, and the header has the Needs Attention button.
 */
type Frame = "app" | "player";
function Framed({ frame, children }: { frame: Frame; children: ReactNode }) {
  return frame === "player" ? <div className="ds-player-theme" data-theme="dark" style={{ padding: 16, background: "var(--canvas)" }}>{children}</div> : <>{children}</>;
}

type Row = { id: string; name: string; status: [string, ChipTone]; age: number; passport: "EU" | "Non-EU"; primary: string[]; secondary: string[]; level: string; manager: string; payment: [string, ChipTone]; issues: IssueItem[]; video: [string, ChipTone] };
const gap = (code: string, label: string): IssueItem => ({ code, label, href: "#edit" });
const critical = (code: string, label: string): IssueItem => ({ code, label, href: "#fix", critical: true });
const rows: Row[] = [
  { id: "1", name: "Chukwuebuka Ezennaya", status: ["Active", "success"], age: 28, passport: "Non-EU", primary: ["ST"], secondary: ["RW", "LW"], level: "Entry Pro", manager: "", payment: ["Paid in full", "success"], issues: [], video: ["OK", "neutral"] },
  { id: "2", name: "Akos Schneider", status: ["Active", "success"], age: 18, passport: "EU", primary: ["GK"], secondary: [], level: "Semi Pro", manager: "Jaden M", payment: ["Payment recorded", "neutral"], issues: [gap("level_missing", "Level not set")], video: ["OK", "neutral"] },
  { id: "3", name: "Andrew Maranta", status: ["Onboarding", "info"], age: 23, passport: "EU", primary: ["CAM"], secondary: ["CM"], level: "Mid-Level Pro", manager: "Christian P", payment: ["Overdue", "danger"], issues: [critical("payment_overdue", "Payment overdue"), gap("dob_missing", "Date of birth missing")], video: ["Broken", "danger"] },
  { id: "4", name: "Domenic-Shawn Davis", status: ["Paused", "warning"], age: 22, passport: "EU", primary: ["ST"], secondary: ["LW"], level: "Entry Pro", manager: "", payment: ["No payment", "neutral"], issues: [], video: ["In progress", "warning"] },
];
const columns: DataTableColumn<Row>[] = [
  { key: "name", header: "Player", render: row => <strong>{row.name}</strong> },
  { key: "status", header: "Status", render: row => <ToneChip tone={row.status[1]}>{row.status[0]}</ToneChip> },
  { key: "age", header: "Age", render: row => <span className="fxp-figure">{row.age}</span> },
  { key: "passport", header: "Passport", render: row => <ToneChip tone={row.passport === "EU" ? "info" : "warning"}>{row.passport}</ToneChip> },
  { key: "positions", header: "Positions", render: row => <PositionChips primary={row.primary} secondary={row.secondary} /> },
  { key: "level", header: "Level", render: row => <ToneChip tone="gold">{row.level}</ToneChip> },
  { key: "manager", header: "Manager", render: row => row.manager || <span className="muted">None</span> },
  { key: "payment", header: "Payment", render: row => <ToneChip tone={row.payment[1]}>{row.payment[0]}</ToneChip> },
  { key: "issues", header: "Issues", render: row => <IssuesChip items={row.issues} name={row.name} /> },
  { key: "video", header: "Video", render: row => <ToneChip tone={row.video[1]}>{row.video[0]}</ToneChip> },
];

function PlayersTableDemo({ frame }: { frame: Frame }) {
  const [tab, setTab] = useState("all"), [pressed, setPressed] = useState(false);
  const tabs = [{ value: "all", label: "All", count: 149 }, { value: "active", label: "Active", count: 120 }, { value: "paused", label: "Paused", count: 4 }, { value: "onboarding", label: "Onboarding", count: 21 }, { value: "completed", label: "Completed", count: 4 }];
  return (
    <Framed frame={frame}>
      <div style={{ display: "grid", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <p className="muted" style={{ margin: 0 }}>Admin · player approver · funds reviewer: you can approve players and confirm payments.</p>
          <AttentionButton count={21} pressed={pressed} onClick={() => setPressed(value => !value)} />
        </div>
        <Tabs tabs={tabs} active={tab} onChange={setTab} label="Player lists" />
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}><strong className="fxp-figure">149 players</strong><ToneChip tone="info" mono>40 EU</ToneChip><ToneChip tone="warning" mono>109 Non-EU</ToneChip></div>
        <RecordDataTable<Row> label="Players" columns={columns} rows={rows} rowKey={row => row.id} rowName={row => row.name} selectable pageSize={20} onPageSizeChange={() => undefined} />
      </div>
    </Framed>
  );
}

type Args = { frame: Frame };
const meta: Meta<Args> = {
  title: "Data/Players table",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
  argTypes: { frame: { control: "inline-radio", options: ["app", "player"] } },
  args: { frame: "app" },
};
export default meta;
type Story = StoryObj<Args>;

export const Table: Story = { name: "Restyled table (Issues and Manager)", render: ({ frame }) => <PlayersTableDemo frame={frame} /> };

export const PillTabs: Story = {
  name: "Pill tabs",
  render: ({ frame }) => <Framed frame={frame}><Tabs tabs={[{ value: "all", label: "All", count: 149 }, { value: "active", label: "Active", count: 120 }, { value: "paused", label: "Paused", count: 4 }]} active="all" label="Lists" /></Framed>,
};

export const ChipTones: Story = {
  name: "Chip tones",
  render: ({ frame }) => (
    <Framed frame={frame}>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{(["neutral", "info", "warning", "danger", "success", "gold"] as const).map(tone => <ToneChip key={tone} tone={tone}>{tone}</ToneChip>)}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{(["neutral", "info", "warning", "danger", "success", "gold"] as const).map(tone => <ToneChip key={tone} tone={tone} mono>12 {tone}</ToneChip>)}</div>
      </div>
    </Framed>
  ),
};

export const Issues: Story = {
  name: "Issues chip and popover",
  render: ({ frame }) => (
    <Framed frame={frame}>
      <div style={{ display: "grid", gap: 16, justifyItems: "start" }}>
        <IssuesChip items={[]} name="No issues" />
        <IssuesChip items={[gap("passport_missing", "Passport not recorded")]} name="Ada" />
        <IssuesChip items={[critical("paid_locked", "Paid but locked: not in GHL"), gap("dob_missing", "Date of birth missing")]} name="Bea" />
        <IssuesList items={[critical("video_broken", "Video broken: files missing"), gap("position_missing", "No positions")]} />
      </div>
    </Framed>
  ),
};

export const NeedsAttention: Story = {
  name: "Needs Attention button",
  render: ({ frame }) => <Framed frame={frame}><div style={{ display: "flex", gap: 12 }}><AttentionButton count={21} onClick={() => undefined} /><AttentionButton count={0} onClick={() => undefined} /><AttentionButton count={null} onClick={() => undefined} /><AttentionButton count={3} pressed onClick={() => undefined} /></div></Framed>,
};
