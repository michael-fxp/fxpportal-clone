import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ActivityList, Avatar, AvatarGroup, ContactList, NotificationList, ProfileSummary, RailSection, RightRail, Button } from "@fxp/design-system";
import { people } from "./fixtures";

const meta = {
  title: "People",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Avatars: Story = {
  name: "Avatar and AvatarGroup",
  render: () => (
    <div className="story-stack">
      <div className="story-row">
        <Avatar name="Jordan Ellis" tone={1} size="sm" />
        <Avatar name="Maya Chen" tone={2} size="md" />
        <Avatar name="Sam Okafor" tone={3} size="lg" />
        <Avatar name="Lena Ruiz" tone="muted" />
      </div>
      <AvatarGroup people={[...people, { name: "Noah Patel", tone: 2 }, { name: "Ava Brooks", tone: 4 }]} max={3} />
    </div>
  ),
};

export const Profile: Story = {
  name: "ProfileSummary",
  render: () => (
    <ProfileSummary
      name="Jordan Ellis"
      role="Centre midfielder"
      location="Manila, Philippines"
      email="jordan@example.com"
      avatar={people[0]}
      completion={72}
      stats={[{ label: "Matches", value: "48" }, { label: "Goals", value: "9" }, { label: "Assists", value: "14" }]}
      actions={<Button variant="secondary" size="small">Edit profile</Button>}
    />
  ),
};

export const Rail: Story = {
  name: "RightRail with lists",
  render: () => {
    function Demo() {
      const [selected, setSelected] = useState("none");
      return (
        <RightRail>
          <RailSection title="Notifications">
            <NotificationList items={[{ id: "n1", title: "Payment receipt uploaded", time: "2 min ago", unread: true }, { id: "n2", title: "Profile approved", time: "Yesterday" }]} />
          </RailSection>
          <RailSection title="Activity">
            <ActivityList items={[{ id: "a1", person: people[1], text: "added a club reference", time: "1 h ago" }]} />
          </RailSection>
          <RailSection title="Contacts">
            <ContactList items={people} onSelect={person => setSelected(person.name)} />
            <p className="story-note" role="status">Selected contact: {selected}</p>
          </RailSection>
          <RailSection title="Empty lists">
            <NotificationList items={[]} empty="You are all caught up." />
          </RailSection>
        </RightRail>
      );
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Maya Chen/ }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Maya Chen");
  },
};

export const EmptyActivity: Story = {
  name: "Empty activity and contacts",
  render: () => <div className="story-grid"><ActivityList items={[]} empty="No recent activity." /><ContactList items={[]} empty="No contacts yet." /></div>,
};
