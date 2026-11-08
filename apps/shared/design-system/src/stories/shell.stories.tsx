import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppShell, Breadcrumbs, Navbar, SearchField, SidebarNav, SidebarToggle, SidebarUser } from "@fxp/design-system";

const meta = {
  title: "Navigation/App shell",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const groups = [
  { items: [{ label: "Dashboard", icon: "dashboard" as const, href: "#dashboard" }] },
  { title: "Player management", collapsible: true, items: [
    { label: "Players", icon: "players" as const, href: "#players" },
    { label: "Onboard Player", icon: "user-plus" as const, href: "#onboarding", nested: true },
    { label: "Approvals", icon: "check-circle" as const, href: "#approvals", badge: 12, nested: true },
  ] },
  { title: "Admin", items: [{ label: "Billing", icon: "requests" as const, href: "#billing", disabled: true, hint: "Coming soon" }] },
  { pinned: true, items: [{ label: "Settings", icon: "settings" as const, href: "#settings" }] },
];

const menu = [
  { label: "Profile", onSelect: () => undefined },
  { label: "Sign out", onSelect: () => undefined, tone: "danger" as const },
];

export const Shell: Story = {
  name: "AppShell with sidebar",
  render: () => (
    <AppShell
      brand="FUTXPERFORM"
      pathname="/dashboard"
      sidebar={<SidebarNav groups={groups} />}
      sidebarFooter={<SidebarUser name="Jordan Ellis" role="Administrator" menu={menu} />}
      navbar={<Navbar start={<SidebarToggle />} breadcrumbs={[{ label: "Dashboard" }]} search={<SearchField value="" onChange={() => undefined} label="Search" placeholder="Search" />} />}
    >
      <Breadcrumbs label="Page path" items={[{ label: "Home", href: "#" }, { label: "Dashboard" }]} />
      <h1>Page content</h1>
      <p>The sidebar collapses on wide screens and opens as a drawer below 900 px. Use the sidebar toggle to try it.</p>
    </AppShell>
  ),
};
