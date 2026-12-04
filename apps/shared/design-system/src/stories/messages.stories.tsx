import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AnnouncementCard, Button, InboxList, MessageComposer, MessageThread, SearchField, ThreadList, TwoPaneEmpty, TwoPaneLayout } from "@fxp/design-system";
import type { ThreadListItem } from "@fxp/design-system";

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

/* Portal issue #419: the two-pane staff inbox. */
const threads: ThreadListItem[] = [
  { key: "ann", name: "Announcements", preview: "Trials in Sweden open next week.", time: "2 Dec", dateTime: "2026-12-02T09:00:00Z", unreadCount: 0, href: "#ann", icon: "megaphone", iconLabel: "Announcements" },
  { key: "a", name: "Mateo Silva", preview: "Thanks! Let me know if the call-up doc is needed.", time: "11:42", dateTime: "2026-12-04T11:42:00Z", unreadCount: 2, href: "#a", current: true },
  { key: "b", name: "Lucas Ferreira", preview: "Uploaded the new highlight reel", time: "10:15", dateTime: "2026-12-04T10:15:00Z", unreadCount: 1, href: "#b" },
  { key: "g", name: "January 2027 intake", preview: "Kofi: See you all on Tuesday", time: "Yesterday", dateTime: "2026-12-03T18:00:00Z", unreadCount: 0, href: "#g", icon: "group", iconLabel: "Group" },
  { key: "c", name: "Diogo Costa", preview: "FXP team: Available for Tuesday trial call", time: "1 Dec", dateTime: "2026-12-01T09:00:00Z", unreadCount: 0, href: "#c" },
];

export const Threads: Story = {
  name: "ThreadList",
  render: () => <div style={{ maxWidth: 380 }}><ThreadList items={threads} /></div>,
};

export const TwoPane: Story = {
  name: "TwoPaneLayout (staff inbox)",
  parameters: { layout: "fullscreen" },
  render: function Render() {
    const [query, setQuery] = useState(""), [value, setValue] = useState("");
    const shown = threads.filter(item => `${item.name} ${item.preview}`.toLowerCase().includes(query.trim().toLowerCase()));
    return (
      <div style={{ padding: 24 }}>
        <TwoPaneLayout active back={<a href="#list">All conversations</a>} list={
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><strong>Messages</strong><Button size="small" icon="new-message">New message</Button></div>
            <SearchField value={query} onChange={setQuery} label="Search conversations" placeholder="Search conversations" shortcut={null} variant="outline" />
            <ThreadList items={shown} empty="No conversation matches." />
          </>
        }>
          <div className="story-stack">
            <MessageThread items={[
              { id: "1", mine: false, sender: "Mateo Silva", body: "Hi, I just uploaded my match clips.", time: "11:38", dateTime: "2026-12-04T11:38:00Z" },
              { id: "2", mine: true, sender: "Sam Staff", body: "Got it, reviewing your clips now.", time: "11:40", dateTime: "2026-12-04T11:40:00Z" },
            ]} />
            <MessageComposer value={value} onChange={setValue} onSend={() => setValue("")} />
          </div>
        </TwoPaneLayout>
      </div>
    );
  },
};

export const TwoPaneNothingOpen: Story = {
  name: "TwoPaneLayout, nothing open",
  parameters: { layout: "fullscreen" },
  render: () => (
    <div style={{ padding: 24 }}>
      <TwoPaneLayout active={false} list={<ThreadList items={threads.map(item => ({ ...item, current: false }))} />}>
        <TwoPaneEmpty title="No conversation open">Choose a player or a group from the list, or start one with New message.</TwoPaneEmpty>
      </TwoPaneLayout>
    </div>
  ),
};
