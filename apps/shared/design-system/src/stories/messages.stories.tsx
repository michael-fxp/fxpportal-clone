import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnnouncementCard, InboxList, MessageComposer, MessageThread } from "@fxp/design-system";

/** Portal issue #266: messaging between a player and the FXP team, and one-way announcements. */
const meta = {
  title: "Messages",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const PlayerThread: Story = {
  name: "Announcement, thread and composer",
  render: function Render() {
    const [value, setValue] = useState("");
    return (
      <div className="story-stack" style={{ maxWidth: 420 }}>
        <AnnouncementCard body="Trials in Sweden open next week. Check your Opportunities tab." time="24 Nov" dateTime="2026-11-24T09:00:00Z" unread />
        <MessageThread items={[
          { id: "1", mine: true, sender: "You", body: "Hi, when will my video be ready?", time: "24 Nov, 10:02", dateTime: "2026-11-24T10:02:00Z" },
          { id: "2", mine: false, sender: "FXP team", body: "Hi Jordan, the editor is on it. You will get a notice when it is ready.", time: "24 Nov, 10:20", dateTime: "2026-11-24T10:20:00Z" },
        ]} />
        <MessageComposer value={value} onChange={setValue} onSend={() => setValue("")} />
      </div>
    );
  },
};

export const Inbox: Story = {
  name: "InboxList",
  render: () => (
    <div style={{ maxWidth: 420 }}>
      <InboxList items={[
        { key: "a", name: "Jordan Ellis", preview: "Hi, when will my video be ready?", time: "10:02", dateTime: "2026-11-24T10:02:00Z", unread: true, href: "#a" },
        { key: "b", name: "Maya Chen", preview: "Thanks!", time: "23 Nov", dateTime: "2026-11-23T10:02:00Z", unread: false, href: "#b" },
      ]} />
    </div>
  ),
};
