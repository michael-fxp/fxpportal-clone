import { redirect } from "next/navigation";
import { BarList, Button, DashboardColumns, DataTable, Metric, MetricGroup, Panel, PriorityDot, StatCard, StatGrid, StatusChip } from "@fxp/design-system";
import { activity, needsAttention, pathway, stats } from "@/lib/dashboard-sample";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { listRegistrations } from "@/server/onboarding-registrations";
import { isSeeded, playerCounts } from "@/server/players-store";
import type { PlayerCounts } from "@/server/players-store";
import { can } from "@/lib/permissions";
import { canWithSettings } from "@/server/permissions";
import { openTaskCount } from "@/server/payment-tasks";

/** Dashboard home. Every figure comes from `dashboard-sample.ts` until real data exists. Closers land on the Closer Dashboard instead (plans 0026, 0031). */
export default async function Dashboard() {
  const current = await session(), user = current!.user;
  if (can(user, "registrations.own")) redirect("/closers");
  if (can(user, "player.self")) redirect("/player/home");
  // Players card is live from the players in D1 (plan 0083) for people who can open Players: zeros before the seed, as after it; only a failed read leaves it on "Coming soon".
  let counts: PlayerCounts | null = null;
  if (can(user, "players.list")) {
    try { counts = await playerCounts(await db()); } catch { console.error(JSON.stringify({ event: "dashboard_player_counts_failed" })); }
    // After the seed, Onboarding also counts the saved registrations not approved yet, as the Players Onboarding tab lists them (before it, the tab lists nothing).
    // A lookup failure leaves the players' count.
    if (counts && await db().then(isSeeded).catch(() => false)) {
      const saved = await db().then(database => listRegistrations(database, { offset: 0, limit: 0 })).then(result => result.total).catch(() => {
        console.error(JSON.stringify({ event: "dashboard_registration_count_failed" }));
        return 0;
      });
      counts = { ...counts, onboarding: counts.onboarding + saved };
    }
  }
  // Issue #344: the open payment tasks, for funds reviewers (a failed read shows no card).
  const paymentTasks = user.status === "active" && await canWithSettings(await db(), user, "funds.review").catch(() => false) ? await openTaskCount(await db()) : null;
  return (
    <>
      <h1 className="sr-only">Dashboard</h1>
      {paymentTasks !== null && (
        <StatGrid>
          <StatCard title="Payment tasks" icon="hand-coins" href="/payment-tasks" value={paymentTasks} caption={paymentTasks ? "Waiting for a funds reviewer or the funds approver" : "Nothing waiting"} />
        </StatGrid>
      )}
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
        <p className="muted dash-note">The Players card is live from the portal's Players list; other figures are sample data until their sources are connected.</p>
      </Panel>
    </>
  );
}
