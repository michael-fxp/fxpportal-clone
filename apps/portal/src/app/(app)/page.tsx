import { redirect } from "next/navigation";
import { BarList, Button, DashboardColumns, DashboardHeader, DataTable, Metric, MetricGroup, Panel, PriorityDot, StatCard, StatGrid, StatusChip } from "@fxp/design-system";
import { activity, needsAttention, pathway, stats } from "@/lib/dashboard-sample";
import { firstName, formatLongDate, greeting, hourIn } from "@/lib/dashboard";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { ghlConfig, playerCounts } from "@/server/ghl";
import { listRegistrations } from "@/server/onboarding-registrations";
import { envValue } from "@/server/runtime-env";
import type { PlayerCounts } from "@/server/ghl";

/** Dashboard home. Every figure comes from `dashboard-sample.ts` until real data exists. Closers land on the Closer Dashboard instead (plans 0026, 0031). */
export default async function Dashboard() {
  const current = await session(), user = current!.user;
  if (user.role === "closer") redirect("/closers");
  if (user.role === "player") redirect("/player");
  // Players card is live from GHL for people who can open Players; if that fails, it stays on "Coming soon".
  let counts: PlayerCounts | null = null;
  if (user.role === "admin") {
    try { counts = await playerCounts(await ghlConfig()); } catch { console.error(JSON.stringify({ event: "dashboard_player_counts_failed" })); }
    // Onboarding also counts the saved registrations not approved yet, as the Players Onboarding tab lists them. A lookup failure leaves the GHL count.
    if (counts) {
      const saved = await db().then(database => listRegistrations(database, { offset: 0, limit: 0 })).then(result => result.total).catch(() => {
        console.error(JSON.stringify({ event: "dashboard_registration_count_failed" }));
        return 0;
      });
      counts = { ...counts, onboarding: counts.onboarding + saved };
    }
  }
  const zone = (await envValue("BUSINESS_TIME_ZONE")) || "Asia/Manila", now = new Date();
  return (
    <>
      <DashboardHeader title={`${greeting(hourIn(now, zone))}, ${firstName(user.name)}.`} subtitle="Here’s what needs attention today." aside={formatLongDate(now, zone)} />
      <StatGrid>{stats.map(stat => counts && stat.title === "Players"
        ? <StatCard key={stat.title} title="Players" icon="players" href="/players" value={counts.active + counts.completed + counts.paused + counts.onboarding}
            rows={[{ value: counts.active, label: "Active", tone: "green" }, { value: counts.paused, label: "Paused", tone: "amber" }, { value: counts.completed, label: "Completed", tone: "blue" }, { value: counts.onboarding, label: "Onboarding", tone: "gray" }]} />
        : <StatCard key={stat.title} {...stat} comingSoon />)}</StatGrid>
      <DashboardColumns>
        <Panel title="Player Pathway Overview" comingSoon><BarList label="Players at each pathway stage" items={pathway} /></Panel>
        <Panel title="Operations Activity" comingSoon action={<span className="muted">{activity.range}</span>}>
          <MetricGroup>
            <Metric value={activity.opportunitiesPosted.value} label="Opportunities Posted" change={activity.opportunitiesPosted.change} />
            <Metric value={activity.playerRequests.value} label="Player Requests" change={activity.playerRequests.change} />
          </MetricGroup>
        </Panel>
      </DashboardColumns>
      <Panel title="Needs Attention" comingSoon action={<Button variant="clear" size="small" disabled>View all →</Button>}>
        <DataTable>
          <thead><tr><th scope="col">Priority</th><th scope="col">Item</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>
            {needsAttention.map(row => (
              <tr key={row.id}>
                <td><PriorityDot tone={row.priority.tone} label={row.priority.label} /></td>
                <td>{row.item}</td><td>{row.type}</td>
                <td><StatusChip tone={row.status.tone}>{row.status.label}</StatusChip></td>
                <td><Button variant="secondary" size="small" disabled title="Sample data">{row.action}</Button></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        <p className="muted dash-note">The Players card is live from the CRM; other figures are sample data until their sources are connected.</p>
      </Panel>
    </>
  );
}
