"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "@/lib/router";
import { Alert, AnnouncementCard, Button, buttonClass, Dropdown, FormField, InboxList, MessageComposer, MessageThread, TextareaField, useToast } from "@fxp/design-system";
import type { InboxItem, ThreadItem } from "@fxp/design-system";
import { MESSAGE_MAX, messageTime, staffThreadHref } from "@/lib/messages";
import { POLL_MS } from "@/lib/notice-alerts";
import { failureMessage } from "@/lib/http";
import { useCrumbTitle } from "./crumb-title";
import { useChatSocket } from "./chat-socket";
import { windowLabel } from "@/lib/pathway";
import { stageName } from "@/lib/player-stage";
import type { StageNumber } from "@/lib/player-stage";
import type { AnnouncementRow, AudienceOptions, InboxRow, PlayerMessages, StaffThread, ThreadMessage } from "@/server/messages";

/**
 * Issue #266: the messaging screens. The player's Messages tab (announcements above the thread, read only; the thread with the FXP team and a reply box), the team's inbox
 * with the announcements, and one thread for the team. Each open thread reloads every 30 s while the tab is visible (the bell's poll alerts of new messages elsewhere),
 * and marks itself read when it shows something new. Times are shown in UTC until the page is on screen, then in the browser's zone.
 */
export const OFFLINE = "We could not reach the server. Try again.";
export function useZone() {
  const [zone, setZone] = useState("UTC");
  useEffect(() => { setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"); }, []);
  return zone;
}
export const threadItems = (messages: readonly ThreadMessage[], mine: ThreadMessage["side"], zone: string): ThreadItem[] =>
  messages.map(message => ({ id: message.id, mine: message.side === mine, sender: message.sender, body: message.body, time: messageTime(message.createdAt, zone), dateTime: message.createdAt }));

/**
 * Reloads `load` every 30 s while visible and on return to the tab. Issue #375: `active` false (the live socket is open) stops it; when the socket opens, one reload
 * catches up on anything missed while it was closed.
 */
export function usePoll(load: () => Promise<void>, active = true) {
  const latest = useRef(load), on = useRef(active), first = useRef(true);
  latest.current = load;
  on.current = active;
  useEffect(() => {
    const tick = () => { if (on.current && document.visibilityState === "visible") void latest.current(); };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!active) void latest.current();
  }, [active]);
}

/** Sends a message, keeping the text on a failure. Answers the stored message, or null with the error set. */
export async function post(url: string, body: unknown): Promise<{ ok: true; message: ThreadMessage } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) return { ok: false, error: await failureMessage(response, "The message could not be sent. Try again.") };
    return { ok: true, message: (await response.json() as { message: ThreadMessage }).message };
  } catch { return { ok: false, error: OFFLINE }; }
}
export const markRead = (url: string) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(response => response.ok).catch(() => false);

/** The scroll anchor under the newest message: brought into view when the count grows. */
export function useBottom(count: number) {
  const end = useRef<HTMLDivElement>(null), seen = useRef(0);
  useEffect(() => { if (count > seen.current) end.current?.scrollIntoView({ block: "end" }); seen.current = count; }, [count]);
  return end;
}

/* ---------- The player's Messages tab ---------- */

export function PlayerMessagesView({ initial }: { initial: PlayerMessages }) {
  const router = useRouter(), zone = useZone();
  const [data, setData] = useState(initial), [draft, setDraft] = useState(""), [error, setError] = useState(""), [sending, setSending] = useState(false);
  const unread = useRef(initial.unread);
  // Opening the tab reads everything; the layout's badge then refreshes.
  const read = useCallback(async () => { if (await markRead("/api/player/messages/read")) router.refresh(); }, [router]);
  useEffect(() => { if (initial.unread > 0) void read(); }, [initial.unread, read]);
  usePoll(async () => {
    const response = await fetch("/api/player/messages", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const next = await response.json() as PlayerMessages;
    setData(next);
    if (next.unread > 0 && next.unread !== unread.current) void read();
    unread.current = next.unread;
  });
  async function send() {
    setSending(true); setError("");
    const result = await post("/api/player/messages", { body: draft });
    setSending(false);
    if (!result.ok) { setError(result.error); return; }
    setDraft(""); setData(current => ({ ...current, messages: [...current.messages, result.message] }));
  }
  const end = useBottom(data.messages.length);
  return (
    <div className="admin-grid ds-messages-page">
      <h1 className="ds-messages-page__title ds-display">Messages</h1>
      {data.announcements.length > 0 && (
        <section aria-label="Announcements" className="ds-messages-page__announcements">
          {data.announcements.map(item => <AnnouncementCard key={item.id} body={item.body} time={messageTime(item.createdAt, zone)} dateTime={item.createdAt} unread={!item.read} />)}
        </section>
      )}
      <section aria-labelledby="thread-title" className="ds-messages-page__thread">
        <h2 id="thread-title" className="ds-messages-page__subtitle">FXP team</h2>
        <p className="ds-messages-page__hint">Ask the team anything about your journey. We reply within 2 business days.</p>
        <MessageThread items={threadItems(data.messages, "player", zone)} label="Your messages with the FXP team" empty="No messages yet. Write to the FXP team below." />
        <div ref={end} />
        <MessageComposer value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void send()} sending={sending} error={error} maxLength={MESSAGE_MAX} label="Message to the FXP team" placeholder="Write to the FXP team" />
      </section>
    </div>
  );
}

/* ---------- The team's thread ---------- */

export function StaffThreadView({ initial, playerHref, live = false }: { initial: StaffThread; /** The player record, for admins; null for staff. */ playerHref: string | null; /** Issue #375: messages_v2 on: live socket. */ live?: boolean }) {
  const router = useRouter(), zone = useZone(), id = initial.player.accountId;
  const [thread, setThread] = useState(initial), [draft, setDraft] = useState(""), [error, setError] = useState(""), [sending, setSending] = useState(false);
  const newest = useRef(initial.messages.at(-1)?.id);
  useCrumbTitle(initial.player.name);
  const read = useCallback(async () => { if (await markRead(`/api/messages/${encodeURIComponent(id)}/read`)) router.refresh(); }, [id, router]);
  useEffect(() => { void read(); }, [read]);
  // Issue #375: a new message arrives live; the 30 s reload runs only while the socket is closed.
  const socket = useChatSocket(live ? `dm:${id}` : null, event => {
    if (event.type !== "message") return;
    setThread(current => current.messages.some(message => message.id === event.id) ? current : { ...current, messages: [...current.messages, { id: event.id, side: event.side, sender: event.sender, body: event.body, createdAt: event.createdAt }] });
    newest.current = event.id;
    if (event.side === "player") void read();
  });
  usePoll(async () => {
    const response = await fetch(`/api/messages/${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const next = await response.json() as StaffThread;
    setThread(next);
    const last = next.messages.at(-1);
    if (last && last.id !== newest.current) { newest.current = last.id; if (last.side === "player") void read(); }
  }, socket !== "open");
  async function send() {
    setSending(true); setError("");
    const result = await post(`/api/messages/${encodeURIComponent(id)}`, { body: draft });
    setSending(false);
    if (!result.ok) { setError(result.error); return; }
    newest.current = result.message.id;
    setDraft(""); setThread(current => current.messages.some(message => message.id === result.message.id) ? current : ({ ...current, messages: [...current.messages, result.message] }));
  }
  const end = useBottom(thread.messages.length);
  return (
    <div className="admin-grid ds-messages-page">
      <div className="ds-messages-page__head">
        <h1 className="ds-messages-page__title">{thread.player.name}</h1>
        <div className="ds-messages-page__links">
          <Link href="/messages" className={buttonClass({ variant: "secondary", size: "small" })}>All messages</Link>
          {playerHref && <Link href={playerHref} className={buttonClass({ variant: "secondary", size: "small" })}>Player record</Link>}
        </div>
      </div>
      <p className="ds-messages-page__hint">The player sees your replies as from the FXP team. Your name is kept for the team.</p>
      <MessageThread items={threadItems(thread.messages, "staff", zone)} label={`Messages with ${thread.player.name}`} empty="No messages yet. Start the conversation below." />
      <div ref={end} />
      {thread.player.active
        ? <MessageComposer value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void send()} sending={sending} error={error} maxLength={MESSAGE_MAX} label={`Reply to ${thread.player.name}`} placeholder="Reply as the FXP team" />
        : <Alert tone="info">This player's account is not active, so no reply can be sent.</Alert>}
    </div>
  );
}

/* ---------- The team's inbox and announcements ---------- */

type AudienceChoice = string; // "live", "window:2027-01", "stage:2"
const audienceBody = (choice: AudienceChoice) => {
  const [kind, value] = choice.split(":");
  return kind === "window" ? { kind, window: value } : kind === "stage" ? { kind, stage: Number(value) } : { kind: "live" };
};
export const players = (count: number) => `${count} ${count === 1 ? "player" : "players"}`;

export function AnnouncementForm({ options }: { options: AudienceOptions }) {
  const router = useRouter(), { toast } = useToast();
  const [choice, setChoice] = useState<AudienceChoice>("live"), [body, setBody] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const choices = [
    { value: "live", label: `All live players (${players(options.live)})` },
    ...options.windows.map(item => ({ value: `window:${item.value}`, label: `Players for ${windowLabel(item.value)} (${players(item.count)})` })),
    ...options.stages.map(item => ({ value: `stage:${item.stage}`, label: `Stage ${item.stage}: ${stageName(item.stage as StageNumber)} (${players(item.count)})` })),
  ];
  async function submit() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/messages/announcements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body, audience: audienceBody(choice) }) });
      if (!response.ok) { setError(await failureMessage(response, "The announcement could not be sent. Try again.")); return; }
      const sent = await response.json() as { recipients: number };
      setBody(""); toast(`Announcement sent to ${players(sent.recipients)}.`, { tone: "success" }); router.refresh();
    } catch { setError(OFFLINE); }
    finally { setBusy(false); }
  }
  return (
    <form className="ds-messages-announce" onSubmit={event => { event.preventDefault(); if (body.trim() && !busy) void submit(); }}>
      <FormField label="Send to">
        <Dropdown value={choice} onChange={setChoice} options={choices} aria-label="Send to" />
      </FormField>
      <FormField label="Announcement" help="Players read it in Messages and cannot reply to it. Each player gets one notification; no email.">
        <TextareaField value={body} maxLength={MESSAGE_MAX} rows={4} onChange={event => { setBody(event.target.value); setError(""); }} invalid={!!error} />
      </FormField>
      <div className="ds-messages-announce__actions">
        <Button type="submit" icon="megaphone" loading={busy} disabled={!body.trim()}>Send announcement</Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}

export function StaffInboxView({ threads, announcements, options }: { threads: InboxRow[]; announcements: AnnouncementRow[]; /** Admins only: the groups to announce to. */ options: AudienceOptions | null }) {
  const zone = useZone();
  const items: InboxItem[] = threads.map(row => ({
    key: row.accountId, name: row.name, preview: `${row.lastSide === "staff" ? "FXP team: " : ""}${row.preview}`, time: messageTime(row.lastAt, zone), dateTime: row.lastAt, unread: row.unread, href: staffThreadHref(row.accountId),
  }));
  return (
    <div className="admin-grid ds-messages-page">
      <h1 className="ds-messages-page__title">Messages</h1>
      <section aria-labelledby="inbox-title" className="ds-messages-page__section">
        <h2 id="inbox-title" className="ds-messages-page__subtitle">Player conversations</h2>
        <InboxList items={items} label="Player conversations" empty="No player has written yet. Open a player record to start a conversation."
          link={(item, content, props) => <Link href={item.href} {...props}>{content}</Link>} />
      </section>
      <section aria-labelledby="announce-title" className="ds-messages-page__section">
        <h2 id="announce-title" className="ds-messages-page__subtitle">Announcements</h2>
        {options && <AnnouncementForm options={options} />}
        {announcements.length
          ? announcements.map(item => <AnnouncementCard key={item.id} body={item.body} time={messageTime(item.createdAt, zone)} dateTime={item.createdAt}
            from={`${item.audience} · by ${item.author} · read by ${item.read} of ${players(item.recipients)}`} />)
          : <p className="ds-messages-page__hint">No announcements yet.</p>}
      </section>
    </div>
  );
}
