import type { ReactNode } from "react";
import { BarList, DashboardColumns, DashboardError, DataTable, EmptyState, Metric, MetricGroup, Panel, PriorityDot, StatCard, StatGrid, StatusChip, buttonClass } from "@fxp/design-system";
import type { IconName, StatRow } from "@fxp/design-system";
import type { AttentionData, CardData, DashboardSummary, PathwayData, PlayersData, Section, ActivityData } from "@/server/dashboard";

/**
 * Issue #381: the staff Dashboard from the loader's summary. Pure markup, so it is tested as HTML. A hidden section renders nothing, an unavailable one an error line (never a 0).
 * Every count links to the list it counts; where the list has no filter, the link opens the whole list (gaps listed in the pull request).
 */
const soonLine = (items: readonly string[]) => items.length ? `Coming soon: ${items.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : "";
const captionOf = (data: CardData) => [data.caption, soonLine(data.comingSoon)].filter(Boolean).join(". ").replace(/\.\./g, ".");
const rowsOf = (data: CardData): StatRow[] => data.figures.map(item => ({ value: item.value, label: item.label, tone: item.tone, href: item.href ?? undefined, linkLabel: item.linkLabel }));

function Card({ title, icon, section }: { title: string; icon: IconName; section: Section<CardData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <StatCard title={title} icon={icon} value="" unavailable comingSoon={section.state === "coming_soon"} />;
  const data = section.data;
  return <StatCard title={title} icon={icon} href={data.href ?? undefined} value={data.total} valueLabel={`${data.total} ${title.toLowerCase()}: ${data.caption?.toLowerCase() ?? ""}`.replace(/: $/, "")}
    caption={captionOf(data)} rows={rowsOf(data)} />;
}

function PlayersCard({ section }: { section: Section<PlayersData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <StatCard title="Players" icon="players" value="" unavailable />;
  const counts = section.data, tab = (key: string) => `/players?tab=${key}`;
  return <StatCard title="Players" icon="players" href="/players" value={counts.total} valueLabel={`${counts.total} players`} rows={[
    { value: counts.active, label: "Active", tone: "green", href: tab("active"), linkLabel: `${counts.active} active players` },
    { value: counts.paused, label: "Paused", tone: "amber", href: tab("paused"), linkLabel: `${counts.paused} paused players` },
    { value: counts.completed, label: "Completed", tone: "blue", href: tab("completed"), linkLabel: `${counts.completed} completed players` },
    { value: counts.onboarding, label: "Onboarding", tone: "gray", href: tab("onboarding"), linkLabel: `${counts.onboarding} players onboarding` },
  ]} />;
}

function PathwayPanel({ section }: { section: Section<PathwayData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <Panel title="Player Pathway Overview" unavailable />;
  const { bars, comingSoon } = section.data;
  return (
    <Panel title="Player Pathway Overview">
      <BarList label="Players at each pathway stage" items={bars.map(bar => ({ label: bar.label, value: bar.value, tone: bar.stage >= 3 ? "gold" : "dark",
        href: bar.href ?? undefined, linkLabel: `${bar.value} ${bar.value === 1 ? "player" : "players"} at ${bar.label}` }))} />
      {comingSoon.length > 0 && <p className="muted dash-note">{soonLine(comingSoon)}</p>}
    </Panel>
  );
}

function ActivityPanel({ section }: { section: Section<ActivityData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <Panel title="Operations Activity" unavailable />;
  const data = section.data;
  return (
    <Panel title="Operations Activity" action={<span className="muted">{data.range}</span>}>
      <MetricGroup>
        {data.metrics.map(metric => <Metric key={metric.key} value={metric.current} label={metric.label} change={metric.change} href={metric.href}
          linkLabel={`${metric.current} ${metric.label.toLowerCase()} in the last 30 days`} />)}
      </MetricGroup>
    </Panel>
  );
}

function AttentionPanel({ section }: { section: Section<AttentionData> }) {
  if (section.state === "hidden") return null;
  if (section.state !== "data") return <Panel title="Needs Attention" unavailable />;
  const { rows, viewAll, failedSources } = section.data;
  return (
    <Panel title="Needs Attention" action={viewAll ? <a className={buttonClass({ variant: "clear", size: "small" })} href={viewAll}>View all</a> : undefined}>
      {rows.length ? (
        <DataTable>
          <thead><tr><th scope="col">Priority</th><th scope="col">Item</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id}>
                <td><PriorityDot tone={row.overdue ? "red" : "amber"} label={row.overdue ? "High" : "Normal"} /></td>
                <td>{row.item}</td><td>{row.type}</td>
                <td><StatusChip tone={row.status.tone}>{row.status.label}</StatusChip></td>
                <td><a className={buttonClass({ variant: "secondary", size: "small" })} href={row.href}>{row.action}<span className="sr-only">: {row.type.toLowerCase()}, {row.item}</span></a></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : <EmptyState>Nothing needs attention right now.</EmptyState>}
      {failedSources.length > 0 && <DashboardError>{failedSources.join(", ")} could not be loaded. Reload the page to try again.</DashboardError>}
    </Panel>
  );
}

function Columns({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean);
  return shown.length > 1 ? <DashboardColumns>{shown}</DashboardColumns> : <>{shown}</>;
}

export function StaffDashboard({ summary }: { summary: DashboardSummary }) {
  const { paymentTasks } = summary;
  return (
    <>
      <h1 className="sr-only">Dashboard</h1>
      {paymentTasks.state !== "hidden" && (
        <StatGrid>
          {paymentTasks.state === "data"
            ? <StatCard title="Payment tasks" icon="hand-coins" href="/payment-tasks" value={paymentTasks.data} caption={paymentTasks.data ? "Waiting for a funds reviewer or the funds approver" : "Nothing waiting"} />
            : <StatCard title="Payment tasks" icon="hand-coins" value="" unavailable />}
        </StatGrid>
      )}
      <StatGrid>
        <PlayersCard section={summary.players} />
        <Card title="Assets" icon="assets" section={summary.assets} />
        <Card title="Requests" icon="requests" section={summary.requests} />
        <Card title="Partners" icon="partners" section={summary.partners} />
        <Card title="Messages" icon="messages" section={summary.messages} />
        <Card title="Opportunities" icon="opportunities" section={summary.opportunities} />
      </StatGrid>
      <Columns>{[
        summary.pathway.state !== "hidden" && <PathwayPanel key="pathway" section={summary.pathway} />,
        summary.activity.state !== "hidden" && <ActivityPanel key="activity" section={summary.activity} />,
      ]}</Columns>
      <AttentionPanel section={summary.attention} />
    </>
  );
}
