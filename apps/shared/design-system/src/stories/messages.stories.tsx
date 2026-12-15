import { useState } from "react";
import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ActionMenu, AnnouncementCard, Badge, Button, ChatHeader, ChatPane, ConversationList, ConversationTitle, DateDivider, Icon, InboxList, MessageBox, MessageComposer, MessageThread, ReadReceipt, SearchField, ThreadList, TwoPaneEmpty, TwoPaneLayout, VerifiedSeal } from "@fxp/design-system";
import type { ConversationItem, ThreadEntry, ThreadListItem } from "@fxp/design-system";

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
        <TwoPaneLayout active back={<a href="#list">All conversations</a>}
          listHeader={
            <>
              <SearchField value={query} onChange={setQuery} label="Search conversations" placeholder="Search" shortcut={null} variant="outline" />
              <Button type="button" variant="secondary" className="ds-two-pane__icon-btn" aria-label="New message" title="New message"><Icon name="new-message" size={18} /></Button>
            </>
          }
          list={<ThreadList items={shown} empty="No conversation matches." />}>
          <ChatPane label="Messages with Mateo Silva"
            header={<ChatHeader name="Mateo Silva" meta="Left Wing · Portugal" actions={<ActionMenu label="Conversation options" items={[{ label: "View profile", icon: "user", onSelect: () => undefined }]} />} />}
            footer={<MessageComposer variant="chat" value={value} onChange={setValue} onSend={() => setValue("")} label="Reply to Mateo Silva" placeholder="Type message" />}>
            <MessageThread variant="chat" items={chat} label="Messages with Mateo Silva" />
          </ChatPane>
        </TwoPaneLayout>
      </div>
    );
  },
};

export const TwoPaneNothingOpen: Story = {
  name: "TwoPaneLayout, nothing open",
  parameters: { layout: "fullscreen" },
  render: function Render() {
    const [query, setQuery] = useState("");
    return (
      <div style={{ padding: 24 }}>
        <TwoPaneLayout active={false}
          listHeader={
            <>
              <SearchField value={query} onChange={setQuery} label="Search conversations" placeholder="Search" shortcut={null} variant="outline" />
              <Button type="button" variant="secondary" className="ds-two-pane__icon-btn" aria-label="New message" title="New message"><Icon name="new-message" size={18} /></Button>
            </>
          }
          list={<ThreadList items={threads.map(item => ({ ...item, current: false }))} />}>
          <TwoPaneEmpty title="No conversation open">Choose a player or a group from the list, or start one with New message.</TwoPaneEmpty>
        </TwoPaneLayout>
      </div>
    );
  },
};

/* ---------- Portal issue #420: the staff chat pane ---------- */

const chat: ThreadEntry[] = [
  { divider: "Dec 1, 2026", key: "2026-12-01", dateTime: "2026-12-01" },
  { id: "c1", mine: false, sender: "Mateo Silva", body: "Hi coach, just registered on the portal. Where should I upload my match clips?", time: "16:15", dateTime: "2026-12-01T16:15:00Z" },
  { id: "c2", mine: true, sender: "Sam Staff", body: "Welcome Mateo! You can upload them under Assets or share the links here.", time: "16:22", dateTime: "2026-12-01T16:22:00Z", showSender: true },
  { divider: "Today", key: "2026-12-04", dateTime: "2026-12-04" },
  { id: "c3", mine: false, sender: "Mateo Silva", body: "I just uploaded my match clips and updated my passport details.", time: "11:38", dateTime: "2026-12-04T11:38:00Z" },
  { id: "c4", mine: true, sender: "You", body: "Got it, reviewing your clips and details now.", time: "11:40", dateTime: "2026-12-04T11:40:00Z", receipt: { seen: true, time: "11:42", dateTime: "2026-12-04T11:42:00Z" } },
];

/** The team's open conversation: the header with the menu, day lines, bubbles (the player's on the left, the team's on the right), the receipt and the pinned composer. */
export const StaffChatPane: Story = {
  name: "ChatPane (staff, issue #420)",
  parameters: { layout: "fullscreen" },
  render: function Render() {
    const [query, setQuery] = useState(""), [value, setValue] = useState("");
    return (
      <div style={{ padding: 24, ["--ds-two-pane-offset" as string]: "48px" }}>
        <TwoPaneLayout active
          listHeader={
            <>
              <SearchField value={query} onChange={setQuery} label="Search conversations" placeholder="Search" shortcut={null} variant="outline" />
              <Button type="button" variant="secondary" className="ds-two-pane__icon-btn" aria-label="New message" title="New message"><Icon name="new-message" size={18} /></Button>
            </>
          }
          list={<ThreadList items={threads} />} back={<a href="#list">All conversations</a>}>
          <ChatPane label="Messages with Mateo Silva"
            header={<ChatHeader name="Mateo Silva" meta="Left Winger · Portugal" actions={<ActionMenu label="Conversation options" items={[{ label: "View profile", icon: "user", onSelect: () => undefined }]} />} />}
            footer={<><MessageComposer variant="chat" value={value} onChange={setValue} onSend={() => setValue("")} label="Reply to Mateo Silva" placeholder="Type message" />
              <p className="ds-chat-pane__note">The player sees your replies as from the FXP team. Your name is kept for the team.</p></>}>
            <MessageThread variant="chat" items={chat} label="Messages with Mateo Silva" />
          </ChatPane>
        </TwoPaneLayout>
      </div>
    );
  },
};

/** A group in the team's chat pane: the group icon and member count; players' names over their bubbles; a deleted message keeps its row. */
export const StaffGroupChat: Story = {
  name: "ChatPane, group (issue #420)",
  parameters: { layout: "fullscreen" },
  render: () => (
    <div style={{ padding: 24 }}>
      <TwoPaneLayout active list={<ThreadList items={threads} />}>
        <ChatPane label="Messages in January intake"
          header={<ChatHeader name="January intake" icon="group" iconLabel="Group" meta={<>12 players + FXP team<Badge muted>Archived</Badge></>}
            actions={<ActionMenu label="Conversation options" items={[{ label: "Members", icon: "group", onSelect: () => undefined }, { label: "Rename", icon: "edit", onSelect: () => undefined }, { label: "Restore", icon: "renew", onSelect: () => undefined }]} />} />}
          footer={<p className="ds-chat-pane__note">This group is archived, so it is read only.</p>}>
          <MessageThread variant="chat" label="Messages in January intake" onDelete={() => undefined} items={[
            { divider: "Yesterday", key: "y" },
            { id: "g1", mine: false, sender: "Ada Lima", body: "Is the trial in Malmö confirmed?", time: "09:10", dateTime: "2026-12-03T09:10:00Z", showSender: true, canDelete: true },
            { id: "g2", mine: false, sender: "Bo Chen", body: "", time: "09:12", dateTime: "2026-12-03T09:12:00Z", showSender: true, deleted: true, canDelete: true },
            { id: "g3", mine: true, sender: "Sam Staff", body: "Yes, details in your Opportunities tab.", time: "09:30", dateTime: "2026-12-03T09:30:00Z", showSender: true, canDelete: true },
          ]} />
        </ChatPane>
      </TwoPaneLayout>
    </div>
  ),
};

/** The small pieces on their own. */
export const ChatPieces: Story = {
  name: "DateDivider and ReadReceipt (issue #420)",
  render: () => (
    <div className="story-stack" style={{ maxWidth: 420 }}>
      <DateDivider label="Today" />
      <DateDivider label="Dec 1, 2026" dateTime="2026-12-01" />
      <ReadReceipt seen={false} />
      <ReadReceipt seen time="11:45" dateTime="2026-12-04T11:45:00Z" />
    </div>
  ),
};

/* ---------- Issue #563: the player's Messages redesign (dark and gold, phone width) ---------- */

const PlayerPhone = ({ children }: { children: ReactNode }) => <div className="ds-player-theme ds-messages-page ds-messages-page--player" data-theme="dark" style={{ display: "grid", gap: 16, maxWidth: 393, padding: 16, background: "var(--canvas)" }}>{children}</div>;
const playerRows: ConversationItem[] = [
  { key: "team", kind: "direct", name: "FUTXPERFORM Team", preview: "FUTXPERFORM Team: Welcome aboard. Your profile is live and clubs can now see it.", time: "Dec 15, 05:51 AM", dateTime: "2026-12-15T05:51:00Z", unread: true, href: "#team" },
  { key: "g1", kind: "group", name: "January 2027 intake", preview: "Maya: Who else is travelling to the Malmö trial next week?", time: "Dec 14, 09:10 PM", dateTime: "2026-12-14T21:10:00Z", unread: true, href: "#g1" },
  { key: "g2", kind: "group", name: "Goalkeepers", preview: "You: Thanks, see you there", time: "Dec 2, 11:00 AM", dateTime: "2026-12-02T11:00:00Z", unread: false, href: "#g2" },
];
const playerThread: ThreadEntry[] = [
  { divider: "Yesterday", key: "2026-12-14", dateTime: "2026-12-14" },
  { id: "1", mine: true, sender: "You", body: "Hi, when will my highlight video be ready?", time: "09:02 AM", dateTime: "2026-12-14T09:02:00Z" },
  { id: "2", mine: false, sender: "FUTXPERFORM Team", body: "Hi Jordan, the editor is on it. You will get a notice when it is ready.", time: "09:20 AM", dateTime: "2026-12-14T09:20:00Z", team: true },
  { divider: "Today", key: "2026-12-15", dateTime: "2026-12-15" },
  { id: "3", mine: false, sender: "Maya", body: "", time: "05:40 AM", dateTime: "2026-12-15T05:40:00Z", deleted: true },
  { id: "4", mine: true, sender: "You", body: "Great, thank you!", time: "05:51 AM", dateTime: "2026-12-15T05:51:00Z", canDelete: true, receipt: { seen: true, time: "05:53 AM", dateTime: "2026-12-15T05:53:00Z" } },
];

export const PlayerConversationList: Story = {
  name: "Player: conversation list (variant player)",
  render: () => (
    <PlayerPhone>
      <section className="ds-messages-page__announcements">
        <h2 className="ds-messages-page__eyebrow">Announcements</h2>
        <AnnouncementCard compact body="Trials in Sweden open next week. Check your Opportunities tab." time="Dec 15, 05:00 AM" dateTime="2026-12-15T05:00:00Z" unread />
      </section>
      <h1 className="ds-messages-page__title ds-display">Messages</h1>
      <ConversationList variant="player" items={playerRows} label="Your conversations" />
    </PlayerPhone>
  ),
};

export const PlayerConversation: Story = {
  name: "Player: conversation (thread and composer, variant player)",
  render: function Render() {
    const [value, setValue] = useState("");
    return (
      <PlayerPhone>
        <ConversationTitle name="FUTXPERFORM Team" verified />
        <MessageBox label="Your messages with the FUTXPERFORM Team">
          <MessageThread variant="player" items={playerThread} onDelete={() => undefined} label="Your messages with the FUTXPERFORM Team" />
        </MessageBox>
        <MessageComposer variant="player" value={value} onChange={setValue} onSend={() => setValue("")} label="Message to the FUTXPERFORM Team" placeholder="Write to the FUTXPERFORM Team" />
      </PlayerPhone>
    );
  },
};

export const PlayerGroupReadOnly: Story = {
  name: "Player: muted in a group (no composer)",
  render: () => (
    <PlayerPhone>
      <ConversationTitle name="January 2027 intake" meta="24 players + FUTXPERFORM Team" />
      <MessageBox label="Messages in January 2027 intake"><MessageThread variant="player" items={playerThread.slice(0, 3)} /></MessageBox>
      <p className="ds-messages-page__hint">You are muted in this group, so you can read but not post.</p>
    </PlayerPhone>
  ),
};

export const PlayerPieces: Story = {
  name: "Player: seal, empty thread and composer near the limit",
  render: function Render() {
    const [value, setValue] = useState("x".repeat(1990));
    return (
      <PlayerPhone>
        <p style={{ display: "flex", gap: 8, alignItems: "center", margin: 0 }}>FUTXPERFORM Team <VerifiedSeal /></p>
        <MessageBox><MessageThread variant="player" items={[]} empty="No messages yet. Say hello below." /></MessageBox>
        <MessageComposer variant="player" value={value} onChange={setValue} onSend={() => setValue("")} />
      </PlayerPhone>
    );
  },
};
