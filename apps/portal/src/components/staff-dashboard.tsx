import type { ReactNode } from "react";
import { AttentionTable, BreakdownCard, ButtonIcon, DashboardColumns, DashboardError, DashboardHeader, Metric, MetricGroup, Panel, PathwayStrip, StatCard, StatGrid, buttonClass } from "@fxp/design-system";
import type { AttentionItem, IconName, PathwayStage, StatRow } from "@fxp/design-system";
import type { AttentionData, CardData, DashboardSummary, PathwayData, PlayersData, Section, ActivityData } from "@/server/dashboard";

/**
 * Issue #381: the staff Dashboard from the loader's summary. Pure markup, so it is tested as HTML. A hidden section renders nothing, an unavailable one an error line (never a 0).
 * Every count links to the list it counts; where the list has no filter, the link opens the whole list (gaps listed in the pull request).
 *
 * Issue #390 (the Stitch layout): a header with "Onboard player", a row of four stat cards (Payment tasks, Messages, Opportunities, Partners), three breakdown cards
 * (Players, Assets, Requests), Player Pathway beside Activity, and Needs Attention with a count badge. Payment tasks is `locked` for staff without funds review: the summary
 * carries no count for them, and the card shows only its title and icon, blurred.
 */
const soonLine = (items: readonly string[]) => items.length ? `Coming soon: ${items.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : "";
const rowsOf = (data: CardData): StatRow[] => data.figures.map(item => ({ value: item.value, label: item.label, tone: item.tone, href: item.href ?? undefined, linkLabel: item.linkLabel }));

/** The text over the locked Payment tasks card; the card is named "Payment tasks, for funds reviewers only". */
export const PAYMENT_TASKS_LOCKED = "For funds reviewers only";

function PaymentTasksCard({ section }: { section: DashboardSummary["paymentTasks"] }) {
  if (section.state === "hidden") return null;
  // Issue #390: the locked state has no data at all; `value` is empty, so no number can reach the HTML.
  if (section.state === "locked") return <StatCard title="Payment tasks" icon="hand-coins" value="" locked={PAYMENT_TASKS_LOCKED} />;
  if (section.state !== "data") return <StatCard title="Payment tasks" icon="hand-coins" value="" unavailable />;
  return <StatCard title="Payment tasks" icon="hand-coins" href="/payment-tasks" value={section.data} caption={section.data ? "Waiting for a funds reviewer or the funds approver" : "None waiting"} />;
}

/** A stat-row card: the headline number and its caption ("2 in review · 1 closed"); the whole card opens its list. */
function StatRowCard({ title, icon, section }: { title: string; icon: IconName; section: Section<CardData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <StatCard title={title} icon={icon} value="" unavailable comingSoon={section.state === "coming_soon"} />;
  const data = section.data;
  return <StatCard title={title} icon={icon} href={data.href ?? undefined} value={data.total} caption={data.caption || undefined} note={soonLine(data.comingSoon) || undefined} />;
}

/** A breakdown card: the big total with its label ("For review", "None waiting"), then each figure with its own link. */
function Breakdown({ title, icon, noun, section }: { title: string; icon: IconName; noun: string; section: Section<CardData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <BreakdownCard title={title} icon={icon} total="" totalLabel="" unavailable />;
  const data = section.data;
  return <BreakdownCard title={title} icon={icon} href={data.href ?? undefined} total={data.total} totalLabel={data.caption ?? ""} totalLinkLabel={`${data.total} ${noun}`}
    rows={rowsOf(data)} note={soonLine(data.comingSoon) || undefined} />;
}

function PlayersCard({ section }: { section: Section<PlayersData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <BreakdownCard title="Players" icon="players" total="" totalLabel="" unavailable />;
  const counts = section.data, tab = (key: string) => `/players?tab=${key}`;
  return <BreakdownCard title="Players" icon="players" href="/players" total={counts.total} totalLabel="Total" totalLinkLabel={`${counts.total} players`} rows={[
    { value: counts.active, label: "Active", tone: "green", href: tab("active"), linkLabel: `${counts.active} active players` },
    { value: counts.paused, label: "Paused", tone: "amber", href: tab("paused"), linkLabel: `${counts.paused} paused players` },
    { value: counts.completed, label: "Completed", tone: "blue", href: tab("completed"), linkLabel: `${counts.completed} completed players` },
    { value: counts.onboarding, label: "Onboarding", tone: "gray", href: tab("onboarding"), linkLabel: `${counts.onboarding} players onboarding` },
  ]} />;
}

function PathwayPanel({ section }: { section: Section<PathwayData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <Panel title="Player Pathway" unavailable />;
  const { bars, comingSoon } = section.data;
  // A stage with no reliable figure yet (Profile live) stays in its place in the journey, marked Soon, with no number.
  const stages: PathwayStage[] = [
    ...comingSoon.map(label => ({ label, soon: true })),
    ...bars.map(bar => ({ label: bar.label, value: bar.value, tone: bar.stage >= 3 ? "gold" as const : "dark" as const, href: bar.href ?? undefined,
      linkLabel: `${bar.value} ${bar.value === 1 ? "player" : "players"} at ${bar.label}` })),
  ];
  return (
    <Panel title="Player Pathway">
      <PathwayStrip label="Players at each pathway stage" stages={stages} />
    </Panel>
  );
}

function ActivityPanel({ section }: { section: Section<ActivityData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <Panel title="Activity" unavailable />;
  const data = section.data;
  return (
    <Panel title="Activity" action={<span className="muted">{data.range}</span>}>
      <MetricGroup layout="rows">
        {data.metrics.map(metric => <Metric key={metric.key} value={metric.current} label={metric.label} change={metric.change} href={metric.href}
          linkLabel={`${metric.current} ${metric.noun} in the last 30 days`} />)}
      </MetricGroup>
    </Panel>
  );
}

function AttentionPanel({ section }: { section: Section<AttentionData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <Panel title="Needs Attention" unavailable />;
  const { rows, viewAll, failedSources } = section.data;
  const items: AttentionItem[] = rows.map(row => ({ id: row.id, priority: row.overdue ? { tone: "red", label: "High" } : { tone: "amber", label: "Normal" }, item: row.item, type: row.type,
    status: row.status, action: { label: row.action, href: row.href, detail: `${row.type.toLowerCase()}, ${row.item}` } }));
  return (
    <Panel title="Needs Attention" count={rows.length} action={viewAll ? <a className={buttonClass({ variant: "clear", size: "small" })} href={viewAll}>View all</a> : undefined}>
      <AttentionTable rows={items} />
      {failedSources.length > 0 && <DashboardError>{failedSources.join(", ")} could not be loaded. Reload the page to try again.</DashboardError>}
    </Panel>
  );
}

/** A grid only when it has something in it. */
function Row({ columns, children }: { columns?: 4; children: ReactNode[] }) {
  return children.some(Boolean) ? <StatGrid columns={columns}>{children}</StatGrid> : null;
}

function Columns({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean);
  return shown.length > 1 ? <DashboardColumns>{shown}</DashboardColumns> : <>{shown}</>;
}

/** `onboard`: the viewer may onboard a player (`players.list`), decided by the page on the server. */
export function StaffDashboard({ summary, onboard = false }: { summary: DashboardSummary; onboard?: boolean }) {
  const visible = <T,>(section: { state: string }, node: T) => section.state === "hidden" ? null : node;
  return (
    <>
      <DashboardHeader title="Dashboard" subtitle="Players, assets, and approvals."
        aside={onboard ? <a className={buttonClass()} href="/onboarding"><ButtonIcon name="user-plus" />Onboard player</a> : undefined} />
      <Row columns={4}>{[
        visible(summary.paymentTasks, <PaymentTasksCard key="payment" section={summary.paymentTasks} />),
        visible(summary.messages, <StatRowCard key="messages" title="Messages" icon="messages" section={summary.messages} />),
        visible(summary.opportunities, <StatRowCard key="opportunities" title="Opportunities" icon="opportunities" section={summary.opportunities} />),
        visible(summary.partners, <StatRowCard key="partners" title="Partners" icon="partners" section={summary.partners} />),
      ]}</Row>
      <Row>{[
        visible(summary.players, <PlayersCard key="players" section={summary.players} />),
        visible(summary.assets, <Breakdown key="assets" title="Assets" icon="assets" noun="assets for review" section={summary.assets} />),
        visible(summary.requests, <Breakdown key="requests" title="Requests" icon="requests" noun="open requests" section={summary.requests} />),
      ]}</Row>
      <Columns>{[
        summary.pathway.state !== "hidden" && <PathwayPanel key="pathway" section={summary.pathway} />,
        summary.activity.state !== "hidden" && <ActivityPanel key="activity" section={summary.activity} />,
      ]}</Columns>
      <AttentionPanel section={summary.attention} />
    </>
  );
}
