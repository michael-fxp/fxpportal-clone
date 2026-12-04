// Markup checks for the messaging pieces (portal issue #266): the thread, the composer, announcements and the inbox. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnnouncementCard, InboxList, MessageComposer, MessageThread } from "../src/components/messages";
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
