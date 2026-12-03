import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ActionMenu, Breadcrumbs, Button, Icon, IconButton, Navbar, SearchField, Tabs, Tooltip } from "@fxp/design-system";

const meta = {
  title: "Navigation",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function TabsDemo() {
  const [active, setActive] = useState("overview");
  const tabs = [{ label: "Overview", value: "overview" }, { label: "Targets", value: "targets" }, { label: "Budget", value: "budget" }];
  return (
    <div>
      <Tabs tabs={tabs} active={active} onChange={setActive} label="Dashboard sections" />
      <p className="story-note">Selected: {tabs.find(tab => tab.value === active)?.label}. Arrow keys, Home and End move between tabs.</p>
    </div>
  );
}
export const TabsStory: Story = {
  name: "Tabs",
  render: () => <TabsDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const overview = canvas.getByRole("tab", { name: "Overview" });
    overview.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Targets" })).toHaveAttribute("aria-selected", "true");
  },
};

function CountTabsDemo() {
  const [active, setActive] = useState("all");
  const tabs = [{ value: "all", label: "All", count: 162 }, { value: "active", label: "Active", count: 149 }, { value: "paused", label: "Paused", count: 4 }, { value: "onboarding", label: "Onboarding", count: 9 }]
    .map(tab => ({ ...tab, countLabel: `${tab.count} players` }));
  return <Tabs tabs={tabs} active={active} onChange={setActive} label="Player lists" />;
}
export const TabsWithCounts: Story = {
  name: "Tabs with counts",
  render: () => <CountTabsDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("tab", { name: "Active, 149 players" }));
    await expect(canvas.getByRole("tab", { name: "Active, 149 players" })).toHaveAttribute("aria-selected", "true");
  },
};

export const BreadcrumbsAndNavbar: Story = {
  name: "Navbar and breadcrumbs",
  render: () => (
    <div className="story-stack">
      <Breadcrumbs label="Player path" items={[{ label: "Players", href: "#" }, { label: "Jordan Ellis" }]} />
      <Navbar
        start={<IconButton aria-label="Open menu"><Icon name="menu" /></IconButton>}
        breadcrumbs={[{ label: "Dashboard", href: "#" }, { label: "Overview" }]}
        search={<SearchField value="" onChange={fn()} placeholder="Search players" label="Search players" />}
        actions={<Button variant="secondary" size="small">Export</Button>}
      />
      <Navbar title="Players" breadcrumbs={[{ label: "Dashboard", href: "#" }, { label: "Players" }]}
        search={<SearchField value="" onChange={fn()} placeholder="Go to page" label="Go to page" />} />
      <Navbar title="Dashboard" breadcrumbs={[{ label: "Dashboard" }]} />
    </div>
  ),
};

function SearchDemo() {
  const [value, setValue] = useState("");
  const results = [
    { id: "1", label: "Jordan Ellis", icon: "players" as const, hint: "Player" },
    { id: "2", label: "Maya Chen", icon: "players" as const, hint: "Player" },
    { id: "3", label: "Club invoices", icon: "requests" as const, hint: "Page", disabled: true },
  ].filter(item => item.label.toLowerCase().includes(value.toLowerCase()));
  return (
    <div className="story-stack">
      <SearchField value={value} onChange={setValue} label="Search" placeholder="Search" results={results} onSelectResult={fn()} />
      <SearchField value="" onChange={fn()} variant="outline" label="Outline search" placeholder="Outline variant" />
      <SearchField value="" onChange={fn()} label="Disabled search" placeholder="Unavailable" disabled />
    </div>
  );
}
export const Search: Story = {
  name: "SearchField",
  render: () => <SearchDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search" }), "Maya");
    await expect(canvas.getByRole("option", { name: /Maya Chen/ })).toBeInTheDocument();
  },
};

export const RowActions: Story = {
  name: "ActionMenu",
  args: {},
  render: () => (
    <div className="story-row">
      <ActionMenu label="Row actions for Jordan Ellis" items={[
        { label: "View profile", onSelect: () => undefined },
        { label: "Edit", onSelect: () => undefined },
        { label: "Suspend", onSelect: () => undefined, disabled: true },
        { label: "Remove", onSelect: () => undefined, tone: "danger" },
      ]} />
      <ActionMenu label="Start-aligned menu" placement="start" items={[{ label: "Duplicate", onSelect: () => undefined }]} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Row actions for Jordan Ellis" }));
    await expect(canvas.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
  },
};

export const GroupedActionMenu: Story = {
  name: "ActionMenu with divider",
  render: () => (
    <div className="story-row">
      <ActionMenu label="Actions for Jordan Ellis" items={[
        { label: "Open CV", onSelect: () => undefined },
        { label: "Copy CV link", onSelect: () => undefined },
        { label: "Open video", onSelect: () => undefined, disabled: true },
        { label: "Copy video link", onSelect: () => undefined, disabled: true },
        { label: "Copy profile", onSelect: () => undefined },
        { divider: true },
        { label: "Mark complete", onSelect: () => undefined },
        { label: "Pause", onSelect: () => undefined },
      ]} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Jordan Ellis" }));
    await expect(within(document.body).getByRole("separator")).toBeInTheDocument();
    await expect(canvas.getAllByRole("menuitem")).toHaveLength(7);
  },
};

export const TooltipStory: Story = {
  name: "Tooltip",
  render: () => (
    <div className="story-row">
      <Tooltip content="Copy link" shortcut="mod+c"><IconButton aria-label="Copy link"><Icon name="file-doc" /></IconButton></Tooltip>
      <Tooltip content="Delete is not available" tone="light" placement="bottom"><Button variant="destructive" disabled>Delete</Button></Tooltip>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole("button", { name: "Copy link" }).focus();
    await expect(await canvas.findByText("Copy link")).toBeInTheDocument();
  },
};
