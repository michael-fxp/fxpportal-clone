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
