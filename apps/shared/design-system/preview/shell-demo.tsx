import { useState } from "react";
import { AppShell, BarList, DashboardColumns, DashboardHeader, Icon, Metric, MetricGroup, Navbar, NavbarSearch, Panel, SidebarNav, SidebarSearch, SidebarToggle, SidebarUser, StatCard, StatGrid, StatusChip, PriorityDot } from "@fxp/design-system";
import type { SidebarGroupData } from "@fxp/design-system";

const groups: SidebarGroupData[] = [
  { items: [
    { label: "Dashboard", icon: "dashboard", href: "/" },
    { label: "Players", icon: "players", href: "/players" },
    { label: "Requests", icon: "requests", href: "/requests", badge: 2 },
    { label: "Messages", icon: "messages", disabled: true, hint: "Soon" },
  ] },
  { title: "Workspaces", action: { label: "Add workspace", href: "/workspaces" }, items: [{ label: "Closers", icon: "workspaces", href: "/closers" }, { label: "Affiliates", icon: "partners", href: "/affiliates" }] },
  { items: [{ label: "Settings", icon: "settings", href: "/settings" }] },
];

/** Sidebar and dashboard widgets inside a fixed-height frame. Navigation is faked with local state. */
export function ShellDemo() {
  const [path, setPath] = useState("/"), [query, setQuery] = useState(""), [find, setFind] = useState("");
  const Link = ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props} onClick={event => { event.preventDefault(); setPath(href); props.onClick?.(event); }}>{children}</a>;
  return (
    <AppShell contained brand="FUTXPERFORM" pathname={path} Link={Link}
      sidebar={<>
        <SidebarUser name="Kate Russell" role="Project manager" menu={[{ label: "Profile", onSelect: () => {} }, { label: "Sign out", tone: "danger", onSelect: () => {} }]} />
        <SidebarSearch value={query} onChange={setQuery} />
        <SidebarNav groups={groups} query={query} />
      </>}
      navbar={<Navbar start={<SidebarToggle />} breadcrumbs={[{ label: "Dashboard", href: "/" }, { label: path === "/" ? "Overview" : path.slice(1) }]}
        search={<NavbarSearch value={find} onChange={setFind} shortcut={null} />}
        actions={<button type="button" className="app-icon-button" aria-label="Notifications"><Icon name="bell" /></button>} />}>
      <DashboardHeader eyebrow="Operations hub" title="Good morning, Kate." subtitle="Here’s what needs attention today." aside="Wed, Oct 21, 2026" />
      <StatGrid>
        <StatCard title="Players" value={248} icon="players" rows={[{ value: 182, label: "Active", tone: "green" }, { value: 21, label: "Paused", tone: "amber" }, { value: 13, label: "Extended", tone: "gray" }]} />
        <StatCard title="Requests" value={12} icon="requests" rows={[{ value: 7, label: "New", tone: "red" }, { value: 3, label: "In Review", tone: "amber" }]} />
        <StatCard title="Messages" value={7} icon="messages" rows={[{ value: 3, label: "Urgent", tone: "red" }, { value: 4, label: "Unread", tone: "blue" }]} />
      </StatGrid>
      <DashboardColumns>
        <Panel title="Pathway"><BarList label="Pathway" items={[{ label: "Asset Creation", value: 52 }, { label: "Profile Live", value: 76 }, { label: "In Discussions", value: 38, tone: "gold" }]} /></Panel>
        <Panel title="Activity" action={<span>Last 30 days</span>}>
          <MetricGroup><Metric value={128} label="Posted" change={{ value: "12%", direction: "up" }} /><Metric value={9} label="Declined" change={{ value: "3%", direction: "down" }} /></MetricGroup>
          <p style={{ marginTop: 16 }}><PriorityDot tone="red" label="High" /> <StatusChip tone="amber">Review</StatusChip> <StatusChip tone="green">Approval</StatusChip> <StatusChip tone="red">New</StatusChip> <StatusChip tone="blue">Info</StatusChip></p>
        </Panel>
      </DashboardColumns>
    </AppShell>
  );
}
