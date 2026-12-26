// Markup checks for the messaging pieces (portal issue #266): the thread, the composer, announcements and the inbox. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnnouncementCard, ChatHeader, ChatPane, ConversationTitle, DateDivider, InboxList, MessageBox, MessageComposer, MessageThread, ReadReceipt, VerifiedSeal } from "../src/components/messages";
import { Icon } from "../src/components/icons";
import { PlayerTabBar } from "../src/components/player-shell";

test("the thread lists messages oldest first, mine on the right side, each with sender and time; empty shows the empty line", () => {
  const html = renderToStaticMarkup(createElement(MessageThread, { items: [
    { id: "1", mine: true, sender: "You", body: "Hello <team>", time: "10:02", dateTime: "2026-11-24T10:02:00Z" },
    { id: "2", mine: false, sender: "FXP team", body: "Hi", time: "10:20", dateTime: "2026-11-24T10:20:00Z" },
  ] }));
  assert.match(html, /^<ol class="ds-message-thread" aria-label="Messages"><li class="ds-message" data-side="mine">/);
  assert.match(html, /<span class="ds-message__sender">You<\/span> <time dateTime="2026-11-24T10:02:00Z">10:02<\/time>/);
  assert.match(html, /<p class="ds-message__body">Hello &lt;team&gt;<\/p>/, "the body is text, never HTML");
  assert.match(html, /data-side="theirs"><p class="ds-message__meta"><span class="ds-message__sender">FXP team/);
  assert.equal(renderToStaticMarkup(createElement(MessageThread, { items: [], empty: "Say hello" })), '<p class="ds-message-thread__empty">Say hello</p>');
});

test("the composer has a labelled textarea with a counter and a Send button that is off while the text is blank", () => {
  const blank = renderToStaticMarkup(createElement(MessageComposer, { value: "  ", onChange: () => undefined, onSend: () => undefined }));
  assert.match(blank, /<textarea[^>]*maxLength="2000" aria-label="Message"/);
  assert.match(blank, /<span class="counter">2\/2000<\/span>/);
  assert.match(blank, /<button[^>]*disabled="" type="submit"/);
  const typed = renderToStaticMarkup(createElement(MessageComposer, { value: "Hi", onChange: () => undefined, onSend: () => undefined, error: "Keep it short." }));
  assert.doesNotMatch(typed, /disabled=""/);
  assert.match(typed, /<p class="ds-message-composer__error" role="alert">Keep it short.<\/p>/);
});

test("an announcement is marked Announcement with an unread dot and has no reply box", () => {
  const html = renderToStaticMarkup(createElement(AnnouncementCard, { body: "Trials open", time: "24 Nov", dateTime: "2026-11-24", unread: true }));
  assert.match(html, /^<article class="ds-announcement" data-unread="true">/);
  assert.match(html, /<span class="ds-announcement__label">Announcement<\/span><span class="ds-announcement__dot"><span class="sr-only">Unread<\/span><\/span>/);
  assert.doesNotMatch(html, /textarea|<form/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(AnnouncementCard, { body: "x", time: "t", dateTime: "d" })), /data-unread|Unread/);
});

test("the inbox marks unread threads and links each one", () => {
  const html = renderToStaticMarkup(createElement(InboxList, { items: [
    { key: "a", name: "Jordan", preview: "Hi", time: "10:02", dateTime: "2026-11-24T10:02:00Z", unread: true, href: "/messages/a" },
    { key: "b", name: "Maya", preview: "Thanks", time: "23 Nov", dateTime: "2026-11-23", unread: false, href: "/messages/b", current: true },
  ] }));
  assert.match(html, /<li data-unread="true"><a href="\/messages\/a" class="ds-inbox__link">/);
  assert.match(html, /<li><a href="\/messages\/b" class="ds-inbox__link" aria-current="page">/);
  assert.equal(renderToStaticMarkup(createElement(InboxList, { items: [] })), '<p class="ds-inbox__empty">No conversations yet.</p>');
});

test("a tab with an unread count shows the badge (99+ above 99) and says it to screen readers; zero shows none", () => {
  const html = renderToStaticMarkup(createElement(PlayerTabBar, { tabs: [
    { label: "Home", href: "/h", icon: "home" }, { label: "Messages", href: "/m", icon: "messages", badge: 3 }, { label: "Me", href: "/me", icon: "user", badge: 0 },
  ] }));
  assert.match(html, /<span class="ds-player-tabs__badge" aria-hidden="true">3<\/span><\/span><span>Messages<span class="sr-only">, 3 unread<\/span><\/span>/);
  assert.equal((html.match(/ds-player-tabs__badge/g) ?? []).length, 1);
  assert.match(renderToStaticMarkup(createElement(PlayerTabBar, { tabs: [{ label: "Home", href: "/h", icon: "home" }, { label: "Messages", href: "/m", icon: "messages", badge: 120 }] })), />99\+</);
});

// Issue #375: group chats.
import { ConversationList, GroupMemberList, MemberPicker } from "../src/components/messages";

test("a deleted message is a tombstone with no text; the team badge and Delete show only when asked for", () => {
  const items = [
    { id: "1", mine: false, sender: "FXP team", body: "Welcome", time: "10:02", dateTime: "2026-12-04T10:02:00Z", team: true },
    { id: "2", mine: true, sender: "You", body: "", time: "10:03", dateTime: "2026-12-04T10:03:00Z", deleted: true, canDelete: true },
    { id: "3", mine: true, sender: "You", body: "Hi all", time: "10:04", dateTime: "2026-12-04T10:04:00Z", canDelete: true },
  ];
  const html = renderToStaticMarkup(createElement(MessageThread, { items, onDelete: () => undefined }));
  assert.match(html, /<span class="ds-message__sender">FXP team<\/span> <span class="ds-message__team">Team<\/span> <time/);
  assert.match(html, /data-deleted="true"><p class="ds-message__meta"><span class="ds-message__sender">You<\/span> <time dateTime="2026-12-04T10:03:00Z">10:03<\/time><\/p><p class="ds-message__body ds-message__body--deleted">Message deleted<\/p>/, "no Delete on a tombstone");
  assert.equal((html.match(/ds-message__delete/g) ?? []).length, 1, "Delete only on the live message that may be deleted");
  assert.doesNotMatch(renderToStaticMarkup(createElement(MessageThread, { items })), /ds-message__delete/, "no handler: no button");
});

test("the conversation list marks 1:1 threads and groups with their icons, unread first as given, and archived groups", () => {
  const html = renderToStaticMarkup(createElement(ConversationList, { items: [
    { key: "g", kind: "group", name: "January intake", preview: "Maya: hi", time: "10:02", dateTime: "2026-12-04T10:02:00Z", unread: true, href: "/messages/groups/g", meta: "12 members" },
    { key: "d", kind: "direct", name: "Jordan", preview: "Thanks", time: "3 Dec", dateTime: "2026-12-03", unread: false, href: "/messages/d" },
    { key: "a", kind: "group", name: "Old squad", preview: "", time: "1 Dec", dateTime: "2026-12-01", unread: false, href: "/messages/groups/a", archived: true },
  ] }));
  assert.match(html, /^<ul class="ds-inbox ds-conversations" aria-label="Conversations"><li data-unread="true" data-kind="group"><a href="\/messages\/groups\/g"/);
  assert.match(html, /data-kind="group"><svg[^>]*aria-label="Group"/);
  assert.match(html, /data-kind="direct"><svg[^>]*aria-label="Direct message"/);
  assert.match(html, /<span class="ds-conversations__meta">12 members<\/span>/);
  assert.match(html, /<li data-kind="group" data-archived="true">/);
  assert.equal(renderToStaticMarkup(createElement(ConversationList, { items: [], empty: "Nothing yet" })), '<p class="ds-inbox__empty">Nothing yet</p>');
});

test("the member picker shows picked chips, Add on each new result, Picked for a chosen one, and stops at the maximum", () => {
  const base = { query: "ma", onQuery: () => undefined, onPick: () => undefined, onUnpick: () => undefined };
  const html = renderToStaticMarkup(createElement(MemberPicker, { ...base, results: [{ id: "a", name: "Maya", detail: "maya@example.test" }, { id: "b", name: "Mateo" }, { id: "c", name: "Marc", detail: "Already in the group", disabled: true }], picked: [{ id: "b", name: "Mateo" }] }));
  assert.match(html, /<li class="ds-member-picker__chip"><span>Mateo<\/span><button type="button" class="ds-member-picker__unpick" aria-label="Remove Mateo">/);
  assert.equal((html.match(/>Add<\/button>/g) ?? []).length, 1, "only Maya can be added: Mateo is picked, Marc is disabled");
  assert.match(html, /<span class="ds-member-picker__added">Picked<\/span>/);
  const full = renderToStaticMarkup(createElement(MemberPicker, { ...base, results: [{ id: "a", name: "Maya" }], picked: [{ id: "b", name: "Mateo" }], max: 1 }));
  assert.match(full, /The group is full \(1 players\)/);
  assert.match(full, /<button[^>]*disabled=""[^>]*>.*Add<\/button>/);
  assert.match(renderToStaticMarkup(createElement(MemberPicker, { ...base, results: [], picked: [] })), /No player matches\./);
  assert.doesNotMatch(renderToStaticMarkup(createElement(MemberPicker, { ...base, query: " ", results: [], picked: [] })), /No player matches/, "nothing typed: no result line");
});

test("the member list offers Mute or Unmute and Remove only with their handlers", () => {
  const members = [{ id: "a", name: "Maya", muted: true }, { id: "b", name: "Mateo", muted: false }];
  const html = renderToStaticMarkup(createElement(GroupMemberList, { members, onMute: () => undefined, onRemove: () => undefined }));
  assert.match(html, /data-muted="true"><span class="ds-member-picker__who"><span class="ds-member-picker__name">Maya<span class="ds-group-members__muted"> · Muted<\/span>/);
  assert.match(html, />Unmute<\/button>/); assert.match(html, />Mute<\/button>/);
  assert.equal((html.match(/>Remove<\/button>/g) ?? []).length, 2);
  assert.doesNotMatch(renderToStaticMarkup(createElement(GroupMemberList, { members })), /<button/);
});

// Issue #419: the two-pane staff inbox.
import { ThreadList, TwoPaneEmpty, TwoPaneLayout } from "../src/components/messages";
import { readFileSync } from "node:fs";

test("the two-pane layout labels the list and the conversation, marks an open conversation and carries the back link", () => {
  const open = renderToStaticMarkup(createElement(TwoPaneLayout, { list: createElement("p", null, "List"), active: true, back: createElement("a", { href: "/messages" }, "All conversations") }, createElement("p", null, "Chat")));
  assert.equal(open, '<div class="ds-two-pane" data-active="true"><aside class="ds-two-pane__list" aria-label="Conversations"><p>List</p></aside><section class="ds-two-pane__main" aria-label="Conversation"><div class="ds-two-pane__back"><a href="/messages">All conversations</a></div><p>Chat</p></section></div>');
  const none = renderToStaticMarkup(createElement(TwoPaneLayout, { list: "L", active: false, listLabel: "Threads", mainLabel: "Thread" }, "C"));
  assert.equal(none, '<div class="ds-two-pane"><aside class="ds-two-pane__list" aria-label="Threads">L</aside><section class="ds-two-pane__main" aria-label="Thread">C</section></div>', "nothing open, no back link");
  assert.match(renderToStaticMarkup(createElement(TwoPaneEmpty, { title: "No conversation open" }, "Choose one.")), /^<div class="ds-two-pane__empty"><span class="ds-two-pane__empty-icon"><svg[^>]*aria-hidden="true"[\s\S]*<p class="ds-two-pane__empty-title">No conversation open<\/p><p class="ds-two-pane__empty-text">Choose one.<\/p><\/div>$/);
});

test("the two panes split one third and two thirds from 1024 px and show one at a time below, with theme tokens only", () => {
  const css = readFileSync(new URL("../src/styles/messages.css", import.meta.url), "utf8"), part = css.slice(css.indexOf(".ds-two-pane{"));
  assert.match(part, /\.ds-two-pane\[data-active\] \.ds-two-pane__list,\.ds-two-pane:not\(\[data-active\]\) \.ds-two-pane__main\{display:none\}/);
  assert.match(part, /@media \(min-width:1024px\)\{\n  \.ds-two-pane\{grid-template-columns:minmax\(0,1fr\) minmax\(0,2fr\);/);
  assert.match(part, /\.ds-two-pane__back\{display:none\}/, "no back link while the list is in view");
  assert.doesNotMatch(part, /#[0-9a-f]{3,8}\b/i, "no hex colours: light and dark come from the theme");
});

test("a thread list row has an avatar (initials, or an icon with its label), the name, the newest message, the time and the unread count", () => {
  const html = renderToStaticMarkup(createElement(ThreadList, { items: [
    { key: "a", name: "Mateo Silva", preview: "Got it", time: "11:42", dateTime: "2026-12-04T11:42:00Z", unreadCount: 3, href: "/messages/a", current: true },
    { key: "g", name: "January intake", preview: "Maya: hi", time: "3 Dec", dateTime: "2026-12-03", unreadCount: 120, href: "/messages/groups/g", icon: "group", iconLabel: "Group" },
    { key: "o", name: "Old squad", preview: "", time: "1 Dec", dateTime: "2026-12-01", unreadCount: 0, href: "/messages/groups/o", icon: "group", iconLabel: "Group", archived: true, meta: "Archived" },
  ] }));
  assert.match(html, /^<ul class="ds-thread-list" aria-label="Conversations"><li data-unread="true"><a href="\/messages\/a" class="ds-thread-list__link" aria-current="page"><span class="ds-avatar ds-avatar--md ds-thread-list__avatar" data-tone="[1-4]" aria-hidden="true">MS<\/span>/);
  assert.match(html, /<span class="ds-thread-list__name">Mateo Silva<\/span><time class="ds-thread-list__time" dateTime="2026-12-04T11:42:00Z">11:42<\/time>/);
  assert.match(html, /<span class="ds-thread-list__preview">Got it<\/span><span class="ds-thread-list__count">3<span class="sr-only"> unread<\/span><\/span>/);
  assert.match(html, /<span class="ds-thread-list__icon"><svg[^>]*aria-label="Group"/);
  assert.match(html, />99\+<span class="sr-only"> unread<\/span>/, "above 99 shows 99+");
  assert.match(html, /<li data-archived="true"><a href="\/messages\/groups\/o" class="ds-thread-list__link">/, "no count and no unread mark at 0");
  assert.match(html, /<span class="ds-thread-list__meta">Archived<\/span>/);
  assert.equal((html.match(/ds-thread-list__count/g) ?? []).length, 2);
  const same = (name: string) => renderToStaticMarkup(createElement(ThreadList, { items: [{ key: "x", name, preview: "", time: "", dateTime: "", unreadCount: 0, href: "#" }] })).match(/data-tone="(\d)"/)![1];
  assert.equal(same("Kofi Mensah"), same("Kofi Mensah"), "a person keeps their avatar tone");
  assert.equal(renderToStaticMarkup(createElement(ThreadList, { items: [], empty: "No conversation matches." })), '<p class="ds-thread-list__empty">No conversation matches.</p>');
});

test("#618 a row with the name, the Player badge and the Payment pending tag lists the name, the badge, the tag and the time in that order", () => {
  const html = renderToStaticMarkup(createElement(ThreadList, { items: [
    { key: "p", name: "Alejandro Fernandez-Rodriguez", preview: "How do I pay by card?", time: "12:51", dateTime: "2026-12-17T12:51:00Z", unreadCount: 1, href: "/messages/p", badge: { label: "Player" }, meta: "Payment pending" },
  ] }));
  assert.match(html, /<span class="ds-thread-list__top"><span class="ds-thread-list__name">Alejandro Fernandez-Rodriguez<\/span><span class="fxp-status[^"]*"[^>]*>Player<\/span><span class="ds-thread-list__meta">Payment pending<\/span><time/);
});

test("the member picker can open one conversation: its result button takes another label and icon; Add stays the default", () => {
  const html = renderToStaticMarkup(createElement(MemberPicker, { query: "ma", onQuery: () => undefined, onPick: () => undefined, onUnpick: () => undefined, picked: [], results: [{ id: "a", name: "Maya", detail: "maya@example.test" }], pickLabel: "Message", pickIcon: "messages" }));
  assert.match(html, />Message<\/button>/);
  assert.doesNotMatch(html, />Add<\/button>/);
});

/* ---------- Portal issue #420: the staff chat pane ---------- */

test("issue #420: the chat thread has day lines, the other side's bubbles on the left with an avatar, mine on the right, and the name only where asked", () => {
  const html = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", label: "Messages with Ada", items: [
    { divider: "Yesterday", key: "2026-12-03", dateTime: "2026-12-03" },
    { id: "1", mine: false, sender: "Ada Player", body: "Hi <coach>", time: "18:05", dateTime: "2026-12-03T18:05:00Z" },
    { divider: "Today", key: "2026-12-04", dateTime: "2026-12-04" },
    { id: "2", mine: true, sender: "Sam Staff", body: "Got it", time: "11:40", dateTime: "2026-12-04T11:40:00Z", showSender: true },
    { id: "3", mine: true, sender: "Me", body: "On it", time: "11:45", dateTime: "2026-12-04T11:45:00Z", receipt: { seen: false } },
  ] }));
  assert.match(html, /^<ol class="ds-message-thread ds-message-thread--chat" aria-label="Messages with Ada"><li class="ds-message-thread__divider"><div class="ds-date-divider"><span class="ds-date-divider__label"><time dateTime="2026-12-03">Yesterday<\/time><\/span><\/div><\/li>/);
  assert.match(html, /<li class="ds-message ds-message--chat" data-side="theirs"><span class="sr-only">Ada Player: <\/span><div class="ds-message__row"><span class="ds-avatar ds-avatar--sm ds-message__avatar"[^>]*aria-hidden="true">AP<\/span><p class="ds-message__bubble">Hi &lt;coach&gt;<\/p><\/div>/, "the body is text, with a decorative avatar");
  assert.match(html, /data-side="mine"><p class="ds-message__from">Sam Staff<\/p><div class="ds-message__row"><p class="ds-message__bubble">Got it<\/p><\/div>/, "another staff member's name over the bubble, no avatar on mine");
  assert.match(html, /<span class="sr-only">Me: <\/span>/, "my own name is for screen readers only");
  assert.match(html, /<p class="ds-message__meta"><time dateTime="2026-12-04T11:45:00Z">11:45<\/time><span class="ds-read-receipt">.*Sent<\/span><\/p>/);
  assert.equal(html.match(/ds-read-receipt/g)?.length, 1, "only the item given a receipt has one");
  assert.equal(renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: [{ divider: "Today", key: "d" }], empty: "Say hello" })), '<p class="ds-message-thread__empty">Say hello</p>', "day lines alone are empty");
});


test("issue #438: a chat message can carry a small note under its bubble (\"Sent from: payment screen\"); only that message", () => {
  const html = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: [
    { id: "m1", mine: false, sender: "Ada", body: "Help", time: "10:02", dateTime: "2026-12-16T10:02:00Z", note: "Sent from: payment screen" },
    { id: "m2", mine: true, sender: "Team", body: "On it", time: "10:03", dateTime: "2026-12-16T10:03:00Z" },
  ] }));
  assert.equal((html.match(/class="ds-message__note"/g) ?? []).length, 1);
  assert.match(html, /<p class="ds-message__note">Sent from: payment screen<\/p>/);
});
test("issue #420: a deleted chat message keeps its row; Delete shows for the allowed ones", () => {
  const html = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", onDelete: () => undefined, items: [
    { id: "1", mine: false, sender: "Ada", body: "", time: "10:00", dateTime: "t1", deleted: true, canDelete: true, showSender: true },
    { id: "2", mine: false, sender: "Bo", body: "Hello", time: "10:01", dateTime: "t2", canDelete: true, showSender: true },
  ] }));
  assert.match(html, /data-deleted="true"><p class="ds-message__from">Ada<\/p><div class="ds-message__row">.*<p class="ds-message__bubble ds-message__bubble--deleted">Message deleted<\/p>/);
  assert.equal(html.match(/ds-message__delete/g)?.length, 1, "no Delete on a deleted message");
  assert.match(html, /aria-label="Delete message from 10:01"/);
});

test("issue #420: the default (player) thread keeps its markup", () => {
  const html = renderToStaticMarkup(createElement(MessageThread, { items: [{ id: "1", mine: true, sender: "You", body: "Hi", time: "10:02", dateTime: "d", showSender: true, receipt: { seen: true, time: "10:03" } }] }));
  assert.equal(html, '<ol class="ds-message-thread" aria-label="Messages"><li class="ds-message" data-side="mine"><p class="ds-message__meta"><span class="ds-message__sender">You</span> <time dateTime="d">10:02</time></p><p class="ds-message__body">Hi</p></li></ol>');
});

test("issue #420: the read receipt says Sent (one tick) or Seen with the time (two ticks)", () => {
  const sent = renderToStaticMarkup(createElement(ReadReceipt, { seen: false }));
  assert.match(sent, /^<span class="ds-read-receipt"><svg[^>]*aria-hidden="true"[\s\S]*<\/svg>Sent<\/span>$/);
  const seen = renderToStaticMarkup(createElement(ReadReceipt, { seen: true, time: "11:45", dateTime: "2026-12-04T11:45:00Z" }));
  assert.match(seen, /^<span class="ds-read-receipt" data-seen="true"><svg[\s\S]*<\/svg>Seen <time dateTime="2026-12-04T11:45:00Z">11:45<\/time><\/span>$/);
  assert.notEqual(sent.match(/<path[^>]*d="([^"]+)"/)?.[1], seen.match(/<path[^>]*d="([^"]+)"/)?.[1], "a different tick icon");
});

test("issue #420: the day line, the chat header and the pane", () => {
  assert.equal(renderToStaticMarkup(createElement(DateDivider, { label: "Today" })), '<div class="ds-date-divider"><span class="ds-date-divider__label">Today</span></div>');
  const person = renderToStaticMarkup(createElement(ChatHeader, { name: "Ada Player", meta: "Left Wing · Portugal", actions: createElement("button", { type: "button" }, "More") }));
  assert.match(person, /^<header class="ds-chat-header"><span class="ds-avatar ds-avatar--md ds-chat-header__avatar"[^>]*aria-hidden="true">AP<\/span><div class="ds-chat-header__text"><h1 class="ds-chat-header__name">Ada Player<\/h1><p class="ds-chat-header__meta">Left Wing · Portugal<\/p><\/div><div class="ds-chat-header__actions"><button type="button">More<\/button><\/div><\/header>$/);
  const group = renderToStaticMarkup(createElement(ChatHeader, { name: "January intake", icon: "group", iconLabel: "Group" }));
  assert.match(group, /<span class="ds-chat-header__icon"><svg[^>]*aria-label="Group"/);
  assert.doesNotMatch(group, /ds-chat-header__meta|ds-chat-header__actions|ds-avatar/, "no line and no actions when not given");
  const pane = renderToStaticMarkup(createElement(ChatPane, { header: createElement("header", null, "H"), footer: "F", label: "Messages with Ada" }, "Thread"));
  assert.equal(pane, '<div class="ds-chat-pane"><header>H</header><div class="ds-chat-pane__body" role="region" aria-label="Messages with Ada" tabindex="0">Thread</div><div class="ds-chat-pane__footer">F</div></div>');
  assert.doesNotMatch(renderToStaticMarkup(createElement(ChatPane, { header: null }, "x")), /ds-chat-pane__footer/);
});

/* ---------- Messages restyle: unified container, compact header, flush rows, inline composer ---------- */

test("two-pane layout pins listHeader and listFooter around a scrolling list when given", () => {
  const html = renderToStaticMarkup(createElement(TwoPaneLayout, {
    listHeader: createElement("div", null, "Search"),
    listFooter: createElement("a", { href: "/messages?archived=1" }, "Archived"),
    list: createElement("ul", null, "Rows"),
    active: false,
  }, "Empty"));
  assert.equal(
    html,
    '<div class="ds-two-pane"><aside class="ds-two-pane__list" aria-label="Conversations"><div class="ds-two-pane__header"><div>Search</div></div><div class="ds-two-pane__scroll"><ul>Rows</ul></div><div class="ds-two-pane__footer"><a href="/messages?archived=1">Archived</a></div></aside><section class="ds-two-pane__main" aria-label="Conversation">Empty</section></div>',
  );
});

test("unified two-pane container has zero gap, one vertical hairline divider, and flush thread rows without a left accent bar", () => {
  const css = readFileSync(new URL("../src/styles/messages.css", import.meta.url), "utf8"), part = css.slice(css.indexOf(".ds-two-pane{"));
  assert.match(part, /\.ds-two-pane\{[^}]*gap:0;[^}]*border:1px solid var\(--line\);[^}]*overflow:hidden\}/);
  assert.match(part, /\.ds-two-pane__list\{border-right:1px solid var\(--line\)\}/);
  assert.match(part, /\.ds-thread-list>li\{border-bottom:1px solid var\(--line\)\}/);
  assert.match(part, /\.ds-thread-list__link\{[^}]*border-radius:0;/);
  assert.doesNotMatch(part, /inset 3px 0 0/, "no left gold accent bar on active thread row");
});

test("inline chat composer renders a single-row textarea and icon send button, hiding the counter until near the limit", () => {
  const blank = renderToStaticMarkup(createElement(MessageComposer, { variant: "chat", value: " ", onChange: () => undefined, onSend: () => undefined, label: "Reply to Ada", placeholder: "Type message" }));
  assert.match(blank, /^<form class="ds-message-composer ds-message-composer--chat">/);
  assert.match(blank, /<textarea class="ds-message-composer__input" aria-label="Reply to Ada" placeholder="Type message" maxLength="2000" rows="1"/);
  assert.match(blank, /<button type="submit" class="ds-message-composer__send" aria-label="Send" disabled=""><svg/);
  assert.doesNotMatch(blank, /ds-message-composer__counter/, "counter stays hidden while well below the limit");

  const typed = renderToStaticMarkup(createElement(MessageComposer, { variant: "chat", value: "Hello", onChange: () => undefined, onSend: () => undefined }));
  assert.doesNotMatch(typed, /disabled=""/);
  assert.doesNotMatch(typed, /ds-message-composer__counter/);

  const nearLimit = renderToStaticMarkup(createElement(MessageComposer, { variant: "chat", value: "x".repeat(1850), onChange: () => undefined, onSend: () => undefined, maxLength: 2000 }));
  assert.match(nearLimit, /<span class="ds-message-composer__counter">1850\/2000<\/span>/);

  const errored = renderToStaticMarkup(createElement(MessageComposer, { variant: "chat", value: "Hi", onChange: () => undefined, onSend: () => undefined, error: "Could not send." }));
  assert.match(errored, /class="ds-message-composer__bar" data-invalid="true"/);
  assert.match(errored, /<p class="ds-message-composer__error" role="alert">Could not send.<\/p>/);
});

test("issue #540: ThreadListSkeleton has rows shaped like the list's (avatar circle, name and preview lines), announced once and hidden row by row", async () => {
  const { ThreadListSkeleton } = await import("../src/components/messages");
  const html = renderToStaticMarkup(createElement(ThreadListSkeleton, { rows: 3 }));
  assert.match(html, /^<div class="ds-thread-list ds-thread-list--skeleton" role="status" aria-live="polite"><span class="ds-skeleton-label">Loading conversations<\/span>/);
  assert.equal(html.match(/class="ds-thread-list__link ds-thread-list__skeleton-row" aria-hidden="true"/g)?.length, 3);
  assert.equal(html.match(/data-variant="circle" style="width:36px;height:36px"/g)?.length, 3);
  assert.equal(renderToStaticMarkup(createElement(ThreadListSkeleton, { rows: 999 })).match(/__skeleton-row/g)?.length, 50, "at most 50 rows");
});

/* ---------- Issue #563: the player's Messages redesign (the `player` variants) ---------- */

const playerRows = [
  { key: "team", kind: "direct" as const, name: "FUTXPERFORM Team", preview: "FUTXPERFORM Team: Welcome aboard, your profile is live and clubs can now see it", time: "Dec 15, 05:51 AM", dateTime: "2026-12-15T05:51:00Z", unread: true, href: "/player/messages/team" },
  { key: "group:g", kind: "group" as const, name: "January intake", preview: "Maya: see you there", time: "Dec 14, 09:10 PM", dateTime: "2026-12-14T21:10:00Z", unread: false, href: "/player/messages/groups/g" },
];

test("issue #563: <Icon name=\"seal-check\" /> renders a Phosphor glyph; the seal is read as Verified", () => {
  assert.match(renderToStaticMarkup(createElement(Icon, { name: "seal-check" })), /^<svg[^>]*aria-hidden="true"/);
  assert.match(renderToStaticMarkup(createElement(VerifiedSeal)), /^<span class="ds-verified-seal" role="img" aria-label="Verified"><svg/);
});

test("issue #563: the player list has no kind icon, the seal only on the team (direct) row, the unread dot with its screen-reader text and the time", () => {
  const html = renderToStaticMarkup(createElement(ConversationList, { variant: "player", items: playerRows, label: "Your conversations" }));
  assert.match(html, /^<ul class="ds-inbox ds-conversations ds-conversations--player" aria-label="Your conversations">/);
  assert.doesNotMatch(html, /ds-conversations__icon|Direct message|aria-label="Group"/, "no kind icon on the player variant");
  assert.equal(html.match(/ds-verified-seal/g)?.length, 1, "one seal in the list");
  const [team, group] = html.split("</li>");
  assert.match(team, /<span class="ds-inbox__name">FUTXPERFORM Team<\/span><span class="ds-verified-seal" role="img" aria-label="Verified">/);
  assert.match(team, /<span class="ds-inbox__dot"><span class="sr-only">Unread<\/span><\/span><time class="ds-inbox__time" dateTime="2026-12-15T05:51:00Z">Dec 15, 05:51 AM<\/time>/);
  assert.doesNotMatch(group, /ds-verified-seal|ds-inbox__dot/, "a group row never shows the seal; a read row shows no dot");
  assert.match(group, /<span class="ds-inbox__preview">Maya: see you there<\/span>/);
  // A group named like the team still gets no seal: the seal follows the kind.
  assert.doesNotMatch(renderToStaticMarkup(createElement(ConversationList, { variant: "player", items: [{ ...playerRows[1], name: "FUTXPERFORM Team" }] })), /ds-verified-seal/);
});

test("issue #563: the player list CSS: hairlines above, below and between rows, a one-line preview, a mono time, a brighter unread preview; tokens only", () => {
  const css = readFileSync(new URL("../src/styles/messages.css", import.meta.url), "utf8"), part = css.slice(css.indexOf("Portal issue 563"));
  assert.match(part, /\.ds-conversations--player\{border-top:1px solid var\(--line\);border-bottom:1px solid var\(--line\)\}/);
  assert.match(part, /\.ds-conversations--player>li\+li\{border-top:1px solid var\(--line\)\}/);
  assert.match(css, /\.ds-inbox__preview\{[^}]*overflow:hidden;text-overflow:ellipsis;white-space:nowrap/);
  assert.match(part, /\.ds-conversations--player \.ds-inbox__time\{[^}]*font-family:"Geist Mono"/);
  assert.match(part, /\.ds-conversations--player>li\[data-unread\] \.ds-inbox__preview\{color:var\(--text-secondary\)\}/);
  assert.match(part, /\.ds-message-box\{height:clamp\([^}]*overflow-y:auto/, "the thread box has a fixed height and scrolls by itself");
  assert.doesNotMatch(part, /#[0-9a-f]{3,8}\b/i, "no hex colours");
});

test("issue #563: the player thread: sender and time over each bubble, mine on the right, day lines, the receipt and Delete under the bubble, tombstones kept", () => {
  const html = renderToStaticMarkup(createElement(MessageThread, { variant: "player", onDelete: () => undefined, items: [
    { divider: "Today", key: "2026-12-15", dateTime: "2026-12-15" },
    { id: "1", mine: false, sender: "FUTXPERFORM Team", body: "Hi <you>", time: "05:51 AM", dateTime: "2026-12-15T05:51:00Z", team: true },
    { id: "2", mine: true, sender: "You", body: "Thanks", time: "05:53 AM", dateTime: "2026-12-15T05:53:00Z", canDelete: true, receipt: { seen: true, time: "05:54 AM", dateTime: "2026-12-15T05:54:00Z" } },
    { id: "3", mine: false, sender: "Maya", body: "", time: "05:55 AM", dateTime: "2026-12-15T05:55:00Z", deleted: true },
  ] }));
  assert.match(html, /^<ol class="ds-message-thread ds-message-thread--player" aria-label="Messages"><li class="ds-message-thread__divider"><div class="ds-date-divider"><span class="ds-date-divider__label"><time dateTime="2026-12-15">Today<\/time>/);
  assert.match(html, /<li class="ds-message ds-message--player" data-side="theirs"><p class="ds-message__meta"><span class="ds-message__sender">FUTXPERFORM Team<\/span><time dateTime="2026-12-15T05:51:00Z">05:51 AM<\/time><\/p><p class="ds-message__bubble">Hi &lt;you&gt;<\/p><\/li>/);
  assert.match(html, /data-side="mine">.*<p class="ds-message__bubble">Thanks<\/p><p class="ds-message__foot"><span class="ds-read-receipt" data-seen="true"><svg[^]*?Seen <time dateTime="2026-12-15T05:54:00Z">05:54 AM<\/time><\/span><button type="button" class="ds-message__delete"/);
  assert.match(html, /data-deleted="true">.*<p class="ds-message__bubble ds-message__bubble--deleted">Message deleted<\/p><\/li>/);
  assert.doesNotMatch(html, /ds-message__team/, "no Team badge: the name says it");
  assert.match(renderToStaticMarkup(createElement(MessageThread, { variant: "player", items: [{ id: "1", mine: true, sender: "You", body: "x", time: "t", dateTime: "d", receipt: { seen: false } }] })), /<span class="ds-read-receipt"><svg[^]*?Sent<\/span>/);
  assert.equal(renderToStaticMarkup(createElement(MessageThread, { variant: "player", items: [], empty: "No messages yet." })), '<p class="ds-message-thread__empty ds-message-thread__empty--player">No messages yet.</p>');
});

test("issue #563: the player composer: textarea and a flush square Send (paper plane), the counter always shown, input capped, Send off while blank or sending", () => {
  const props = { onChange: () => undefined, onSend: () => undefined, label: "Message to the FUTXPERFORM Team", placeholder: "Write to the FUTXPERFORM Team", variant: "player" as const };
  const blank = renderToStaticMarkup(createElement(MessageComposer, { ...props, value: "" }));
  assert.match(blank, /^<form class="ds-message-composer ds-message-composer--player"><div class="ds-message-composer__row"><textarea class="ds-message-composer__input" aria-label="Message to the FUTXPERFORM Team" placeholder="Write to the FUTXPERFORM Team" maxLength="2000" rows="2"/);
  assert.match(blank, /<button type="submit" class="ds-message-composer__send" aria-label="Send" disabled=""><svg/);
  assert.match(blank, /<span class="ds-message-composer__counter">0\/2000<\/span>/, "the counter shows at 0");
  const typed = renderToStaticMarkup(createElement(MessageComposer, { ...props, value: "Hello" }));
  assert.match(typed, /<span class="ds-message-composer__counter">5\/2000<\/span>/);
  assert.doesNotMatch(typed, /disabled=""/);
  assert.match(renderToStaticMarkup(createElement(MessageComposer, { ...props, value: "Hello", sending: true })), /aria-label="Send" disabled="" aria-busy="true"/);
  assert.match(renderToStaticMarkup(createElement(MessageComposer, { ...props, value: "Hi", error: "Could not send." })), /data-invalid="true"[^]*<p class="ds-message-composer__error" role="alert">Could not send.<\/p>/);
});

test("issue #563: the compact announcement, the conversation title (seal only when verified) and the thread's scrolling box", () => {
  assert.match(renderToStaticMarkup(createElement(AnnouncementCard, { compact: true, body: "Trials", time: "Dec 15, 05:51 AM", dateTime: "d" })), /^<article class="ds-announcement ds-announcement--compact">/);
  assert.match(renderToStaticMarkup(createElement(AnnouncementCard, { body: "Trials", time: "t", dateTime: "d" })), /^<article class="ds-announcement">/, "the staff card keeps its class");
  assert.equal(renderToStaticMarkup(createElement(ConversationTitle, { name: "FUTXPERFORM Team", verified: true })).match(/ds-verified-seal/g)?.length, 1);
  const group = renderToStaticMarkup(createElement(ConversationTitle, { name: "January intake", meta: "12 players" }));
  assert.equal(group, '<header class="ds-conversation-title"><h1 class="ds-conversation-title__name"><span class="ds-conversation-title__text">January intake</span></h1><p class="ds-conversation-title__meta">12 players</p></header>');
  assert.equal(renderToStaticMarkup(createElement(MessageBox, { label: "Messages in X", children: "x" })), '<div class="ds-message-box" role="region" aria-label="Messages in X" tabindex="0">x</div>');
});

test("issue #563: the staff variants do not change: the default and chat threads and composers keep their classes, the list keeps its icons", () => {
  const list = renderToStaticMarkup(createElement(ConversationList, { items: playerRows }));
  assert.match(list, /^<ul class="ds-inbox ds-conversations" aria-label="Conversations">/);
  assert.match(list, /ds-conversations__icon/);
  assert.doesNotMatch(list, /ds-verified-seal|ds-conversations--player/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: [{ id: "1", mine: true, sender: "A", body: "b", time: "t", dateTime: "d" }] })), /--player/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(MessageComposer, { variant: "chat", value: "", onChange: () => undefined, onSend: () => undefined })), /--player|ds-message-composer__row/);
  assert.match(renderToStaticMarkup(createElement(MessageComposer, { value: "", onChange: () => undefined, onSend: () => undefined })), /^<form class="ds-message-composer">/);
});

test("issue 604: a sender badge sits after the name on a chat bubble (with the name) and on a thread list row; no badge, none shown", () => {
  const thread = renderToStaticMarkup(createElement(MessageThread, { variant: "chat", items: [
    { id: "a", mine: false, sender: "Alex Player", body: "Hi", time: "10:00", dateTime: "2026-12-01T10:00:00Z", showSender: true, badge: { label: "Player", tone: "neutral" } },
    { id: "b", mine: false, sender: "Pat Parent", body: "Hello", time: "10:01", dateTime: "2026-12-01T10:01:00Z", showSender: true, badge: { label: "Guardian", tone: "info" } },
    { id: "c", mine: true, sender: "Ada", body: "Reply", time: "10:02", dateTime: "2026-12-01T10:02:00Z" },
  ] }));
  assert.match(thread, /Alex Player<span class="fxp-status fxp-status--neutral">Player<\/span>/);
  assert.match(thread, /Pat Parent<span class="fxp-status fxp-status--info">Guardian<\/span>/);
  assert.equal((thread.match(/fxp-status--/g) ?? []).length, 2, "none on the team's own bubble");
  const list = renderToStaticMarkup(createElement(ThreadList, { items: [
    { key: "1", name: "Alex Player", preview: "x", time: "", dateTime: "", unreadCount: 0, href: "#1", badge: { label: "Guardian", tone: "info" } },
    { key: "2", name: "Bea Player", preview: "y", time: "", dateTime: "", unreadCount: 0, href: "#2" },
  ] }));
  assert.match(list, /Alex Player<\/span><span class="fxp-status fxp-status--info">Guardian<\/span>/);
  assert.equal((list.match(/fxp-status/g) ?? []).length, 2, "one badge: the row without one shows none");
});

test("the member picker limits the search box when it has a maxLength (issue #642)", () => {
  const base = { query: "ma", onQuery: () => undefined, onPick: () => undefined, onUnpick: () => undefined, results: [], picked: [] };
  assert.match(renderToStaticMarkup(createElement(MemberPicker, { ...base, maxLength: 60 })), /<input[^>]*maxLength="60"/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(MemberPicker, base)), /maxLength/);
});

test("portal issue 794: the player composer shows every line of a prefilled message, two at least and seven at most", () => {
  const rows = (value: string) => renderToStaticMarkup(createElement(MessageComposer, { variant: "player", value, onChange: () => undefined, onSend: () => undefined })).match(/rows="(\d+)"/)?.[1];
  assert.deepEqual([rows(""), rows("One line"), rows("1\n2\n3\n4\n5"), rows("\n".repeat(20))], ["2", "2", "5", "7"]);
});
