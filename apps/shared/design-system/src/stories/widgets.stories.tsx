import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ConnectedAccounts, DashboardLayout, DatedActivity, DeliveryList, FileList, FileUploadCard, StatBand, Panel, RightRail, RailSection, NotificationList } from "@fxp/design-system";
import { people } from "./fixtures";

const meta = {
  title: "Dashboard/Widgets",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Accounts: Story = {
  name: "ConnectedAccounts",
  render: () => {
    function Demo() {
      const [accounts, setAccounts] = useState([
        { id: "gmail", name: "Gmail", description: "Send onboarding emails from your inbox.", monogram: "G", connected: true },
        { id: "calendar", name: "Calendar", description: "Show trial dates on the calendar.", monogram: "C", connected: false },
      ]);
      return <ConnectedAccounts accounts={accounts} onChange={(id, connected) => setAccounts(list => list.map(item => item.id === id ? { ...item, connected } : item))} notice="Changes apply after you save." />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("switch", { name: "Calendar connected" }));
    await expect(canvas.getByRole("switch", { name: "Calendar connected" })).toBeChecked();
  },
};

export const Deliveries: Story = {
  name: "DeliveryList",
  render: () => (
    <DeliveryList
      items={[
        { id: "d1", name: "Training kit", recipient: "Jordan Ellis", status: { label: "Shipped", tone: "green" } },
        { id: "d2", name: "Club scarf", recipient: "Maya Chen", status: { label: "Packing", tone: "amber" } },
      ]}
      menu={item => [{ label: `Mark ${item.name} delivered`, onSelect: fn() }, { label: "Cancel", onSelect: fn(), tone: "danger" }]}
    />
  ),
};

export const EmptyDeliveries: Story = {
  name: "DeliveryList (empty)",
  render: () => <DeliveryList items={[]} empty="No deliveries this month." />,
};

export const Files: Story = {
  name: "FileList",
  render: () => (
    <FileList files={[
      { id: "f1", name: "Contract-2026.pdf", size: "1.2 MB", date: "12 Oct", owner: "Jordan Ellis", href: "#f1", kind: "file-pdf" },
      { id: "f2", name: "Headshot.png", size: "480 KB", date: "9 Oct", owner: "Maya Chen", href: "#f2", kind: "file-image" },
    ]} />
  ),
};

export const Upload: Story = {
  name: "FileUploadCard",
  render: () => {
    function Demo() {
      return <FileUploadCard label="Upload documents" accept=".pdf,.png,.jpg" maxFiles={3} onUpload={fn()} />;
    }
    return <div className="story-stack"><Demo /></div>;
  },
};

export const Activity: Story = {
  name: "DatedActivity",
  render: () => {
    function Demo() {
      const [selected, setSelected] = useState("14");
      return (
        <DatedActivity
          days={[
            { key: "13", weekday: "Tue", day: 13, hasEvents: true },
            { key: "14", weekday: "Wed", day: 14, hasEvents: true },
            { key: "15", weekday: "Thu", day: 15 },
          ]}
          selected={selected}
          onSelect={setSelected}
          events={[
            { id: "e1", dayKey: "13", title: "Trial session", time: "09:00", person: people[0] },
            { id: "e2", dayKey: "14", title: "Medical check", time: "11:30", person: people[2] },
          ]}
        />
      );
    }
    return <Demo />;
  },
};

export const Stats: Story = {
  name: "StatBand",
  render: () => <StatBand items={[{ label: "Players", value: "1,284", tone: 1 }, { label: "Pending", value: "36", tone: 2 }, { label: "Approved", value: "918", tone: 3 }, { label: "Archived", value: "81", tone: "muted" }]} />,
};

export const Layout: Story = {
  name: "DashboardLayout with rail",
  render: () => (
    <DashboardLayout
      main={<Panel title="Main column"><p>Charts, tables and boards go here.</p></Panel>}
      rail={<RightRail><RailSection title="Notifications"><NotificationList items={[{ id: "n1", title: "New application", time: "Now", unread: true }]} /></RailSection></RightRail>}
    />
  ),
};
