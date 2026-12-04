"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "@/lib/router";
import {
  Alert, AnnouncementCard, Badge, Button, buttonClass, ConfirmModal, ConversationList, Dropdown, FormField, GroupMemberList, Input, MemberPicker, MessageComposer, MessageThread, Modal, ModalFooter, PromptModal, useToast,
} from "@fxp/design-system";
import type { ConversationItem, PickerPerson, ThreadItem } from "@fxp/design-system";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { GROUP_MAX_MEMBERS, GROUP_NAME_MAX, MESSAGE_MAX, TEAM_NAME, messageTime, staffGroupHref } from "@/lib/messages";
import { failureMessage } from "@/lib/http";
import { windowLabel } from "@/lib/pathway";
import { stageName } from "@/lib/player-stage";
import type { StageNumber } from "@/lib/player-stage";
import type { AnnouncementRow, AudienceOptions, PlayerMessages, ThreadMessage } from "@/server/messages";
import type { Candidate, ConversationRow, GroupMemberRow, GroupMessage, GroupThread } from "@/server/group-messages";
import { useChatSocket } from "./chat-socket";
import { useCrumbTitle } from "./crumb-title";
import { AnnouncementForm, OFFLINE, markRead, players, post, threadItems, useBottom, usePoll, useZone } from "./messages";

/**
 * Issue #375: the messaging screens with the messages_v2 switch on. One mixed list of 1:1 threads and groups for the team and for each player, the player's thread with the
 * FXP team on its own page, and one group screen for both sides (the same thread component as 1:1). Each open conversation has a live socket; its 30 s reload (#266) runs
 * only while the socket is closed. Lists keep their 30 s reload and also reload on a live "changed" or "unread" event. Names: a player sees staff as "FXP team" (gold
 * badge) and other players by first name; the team sees real names.
 */
const json = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function send(url: string, init: RequestInit, fallback: string): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, init);
    if (!response.ok) return { ok: false, error: await failureMessage(response, fallback) };
    return { ok: true, body: await response.json() as Record<string, unknown> };
  } catch { return { ok: false, error: OFFLINE }; }
}
const conversationItems = (rows: readonly ConversationRow[], zone: string): ConversationItem[] => rows.map(row => ({
  key: row.key, kind: row.kind, name: row.name, preview: row.preview, time: row.lastAt ? messageTime(row.lastAt, zone) : "", dateTime: row.lastAt, unread: row.unread, href: row.href, archived: row.archived,
  meta: row.kind === "group" ? `${players(row.memberCount ?? 0)} + ${TEAM_NAME}${row.archived ? " · Archived" : ""}` : undefined,
}));
/** A throttled router.refresh(), so the layout's unread badge follows live events without a reload per event. */
function useRefreshSoon() {
  const router = useRouter(), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(() => { if (!timer.current) timer.current = setTimeout(() => { timer.current = undefined; router.refresh(); }, 1500); }, [router]);
}

/** In the layout: the inbox room, so the Messages badge follows new messages on any page. Renders nothing. */
export function ChatBadgeListener() {
  const refresh = useRefreshSoon();
  useChatSocket("inbox", event => { if (event.type === "unread" || event.type === "changed") refresh(); });
  return null;
}

/* ---------- Lists ---------- */

export function StaffConversationsView({ initial, announcements, options, canManage, archived }: {
  initial: ConversationRow[]; announcements: AnnouncementRow[]; /** Admins only: the groups to announce to and to add by. */ options: AudienceOptions | null; canManage: boolean; archived: boolean;
}) {
  const zone = useZone(), refresh = useRefreshSoon();
  const [rows, setRows] = useState(initial), [creating, setCreating] = useState(false);
  // Moving between /messages and /messages?archived=1 keeps this component: take the server's new rows at once.
  useEffect(() => setRows(initial), [initial]);
  const load = useCallback(async () => {
    const response = await fetch(`/api/messages/conversations${archived ? "?archived=1" : ""}`, { cache: "no-store" }).catch(() => null);
    if (response?.ok) setRows((await response.json() as { conversations: ConversationRow[] }).conversations);
  }, [archived]);
  useChatSocket("inbox", event => { if (event.type === "unread" || event.type === "changed") { void load(); refresh(); } });
  usePoll(load);
  return (
    <div className="admin-grid ds-messages-page">
      <div className="ds-messages-page__head">
        <h1 className="ds-messages-page__title">Messages</h1>
        <div className="ds-messages-page__links">
          <Link href={archived ? "/messages" : "/messages?archived=1"} className={buttonClass({ variant: "secondary", size: "small" })}>{archived ? "Active conversations" : "Archived groups"}</Link>
          {canManage && !archived && <Button size="small" icon="group" onClick={() => setCreating(true)}>New group</Button>}
        </div>
      </div>
      <section aria-labelledby="inbox-title" className="ds-messages-page__section">
        <h2 id="inbox-title" className="ds-messages-page__subtitle">{archived ? "Archived groups" : "Conversations"}</h2>
        <p className="ds-messages-page__hint">{archived ? "Archived groups are read only." : "Player threads and groups, unread first. Every staff member is in every group."}</p>
        <ConversationList items={conversationItems(rows, zone)} label={archived ? "Archived groups" : "Conversations"}
          empty={archived ? "No archived groups." : "No conversations yet. Open a player record to write to a player, or make a group."}
          link={(item, content, props) => <Link href={item.href} {...props}>{content}</Link>} />
      </section>
      {!archived && (
        <section aria-labelledby="announce-title" className="ds-messages-page__section">
          <h2 id="announce-title" className="ds-messages-page__subtitle">Announcements</h2>
          {options && <AnnouncementForm options={options} />}
          {announcements.length
            ? announcements.map(item => <AnnouncementCard key={item.id} body={item.body} time={messageTime(item.createdAt, zone)} dateTime={item.createdAt}
              from={`${item.audience} · by ${item.author} · read by ${item.read} of ${players(item.recipients)}`} />)
            : <p className="ds-messages-page__hint">No announcements yet.</p>}
        </section>
      )}
      {creating && <NewGroupModal onClose={() => setCreating(false)} />}
    </div>
  );
}

export function PlayerConversationsView({ initial, data }: { initial: ConversationRow[]; data: PlayerMessages }) {
  const zone = useZone(), refresh = useRefreshSoon();
  const [rows, setRows] = useState(initial);
  // Seeing the announcements reads them (the thread with the team is read on its own page).
  useEffect(() => { if (data.announcements.some(item => !item.read)) void markRead("/api/player/messages/read?scope=announcements").then(ok => { if (ok) refresh(); }); }, [data.announcements, refresh]);
  const load = useCallback(async () => {
    const response = await fetch("/api/player/messages/conversations", { cache: "no-store" }).catch(() => null);
    if (response?.ok) setRows((await response.json() as { conversations: ConversationRow[] }).conversations);
  }, []);
  useChatSocket("inbox", event => { if (event.type === "unread" || event.type === "changed") { void load(); refresh(); } });
  usePoll(load);
  return (
    <div className="admin-grid ds-messages-page">
      <h1 className="ds-messages-page__title ds-display">Messages</h1>
      {data.announcements.length > 0 && (
        <section aria-label="Announcements" className="ds-messages-page__announcements">
          {data.announcements.map(item => <AnnouncementCard key={item.id} body={item.body} time={messageTime(item.createdAt, zone)} dateTime={item.createdAt} unread={!item.read} />)}
        </section>
      )}
      <section aria-labelledby="conversations-title" className="ds-messages-page__section">
        <h2 id="conversations-title" className="ds-messages-page__subtitle">Conversations</h2>
        <ConversationList items={conversationItems(rows, zone)} label="Your conversations" link={(item, content, props) => <Link href={item.href} {...props}>{content}</Link>} />
      </section>
    </div>
  );
}

/* ---------- The player's thread with the FXP team (its own page with messages_v2) ---------- */

export function PlayerTeamThreadView({ initial, accountId }: { initial: PlayerMessages; accountId: string }) {
  const zone = useZone(), refresh = useRefreshSoon();
  const [messages, setMessages] = useState(initial.messages), [draft, setDraft] = useState(""), [error, setError] = useState(""), [sending, setSending] = useState(false);
  const read = useCallback(async () => { if (await markRead("/api/player/messages/read")) refresh(); }, [refresh]);
  useEffect(() => { void read(); }, [read]);
  const add = (message: ThreadMessage) => setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message]);
  const socket = useChatSocket(`dm:${accountId}`, event => {
    if (event.type !== "message") return;
    add({ id: event.id, side: event.side, sender: event.side === "staff" ? TEAM_NAME : "You", body: event.body, createdAt: event.createdAt });
    if (event.side === "staff") void read();
  });
  usePoll(async () => {
    const response = await fetch("/api/player/messages", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const next = await response.json() as PlayerMessages;
    if (next.messages.at(-1)?.id !== messages.at(-1)?.id) { setMessages(next.messages); void read(); }
  }, socket !== "open");
  async function submit() {
    setSending(true); setError("");
    const result = await post("/api/player/messages", { body: draft });
    setSending(false);
    if (!result.ok) { setError(result.error); return; }
    setDraft(""); add(result.message);
  }
  const end = useBottom(messages.length);
  const items = threadItems(messages, "player", zone).map(item => ({ ...item, team: !item.mine }));
  return (
    <div className="admin-grid ds-messages-page">
      <div className="ds-messages-page__head">
        <h1 className="ds-messages-page__title ds-display">{TEAM_NAME}</h1>
        <Link href="/player/messages" className={buttonClass({ variant: "secondary", size: "small" })}>All messages</Link>
      </div>
      <p className="ds-messages-page__hint">Ask the team anything about your journey. We reply within 2 business days.</p>
      <MessageThread items={items} label="Your messages with the FXP team" empty="No messages yet. Write to the FXP team below." />
      <div ref={end} />
      <MessageComposer value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void submit()} sending={sending} error={error} maxLength={MESSAGE_MAX} label="Message to the FXP team" placeholder="Write to the FXP team" />
    </div>
  );
}

/* ---------- One group, for the team and for its players ---------- */

const groupItems = (messages: readonly GroupMessage[], side: "player" | "staff", zone: string): ThreadItem[] => messages.map(message => ({
  id: message.id, mine: message.mine, sender: message.mine && side === "player" ? "You" : message.sender, body: message.body, time: messageTime(message.createdAt, zone), dateTime: message.createdAt,
  deleted: message.deleted, team: side === "player" && message.team, canDelete: side === "staff" || message.mine,
}));

export function GroupThreadView({ initial, side, members: initialMembers = [], canManage = false, options = null }: {
  initial: GroupThread; side: "player" | "staff"; /** Staff: the members. */ members?: GroupMemberRow[]; /** Admins with messages.groups. */ canManage?: boolean; options?: AudienceOptions | null;
}) {
  const zone = useZone(), refresh = useRefreshSoon(), { toast } = useToast(), id = initial.group.id;
  const base = side === "staff" ? `/api/messages/groups/${encodeURIComponent(id)}` : `/api/player/messages/groups/${encodeURIComponent(id)}`;
  const [thread, setThread] = useState(initial), [members, setMembers] = useState(initialMembers), [gone, setGone] = useState(false);
  const [draft, setDraft] = useState(""), [error, setError] = useState(""), [sending, setSending] = useState(false);
  const [dialog, setDialog] = useState<null | "members" | "rename" | "archive" | { delete: string }>(null), [busy, setBusy] = useState(false), [dialogError, setDialogError] = useState("");
  useCrumbTitle(thread.group.name);
  const read = useCallback(async () => { if (await markRead(`${base}/read`)) refresh(); }, [base, refresh]);
  useEffect(() => { void read(); }, [read]);
  const load = useCallback(async () => {
    const response = await fetch(base, { cache: "no-store" }).catch(() => null);
    if (response?.status === 404) { setGone(true); return; }
    if (!response?.ok) return;
    const next = await response.json() as GroupThread & { members?: GroupMemberRow[] };
    setThread({ group: next.group, messages: next.messages });
    if (next.members) setMembers(next.members);
  }, [base]);
  const onEvent = (event: ChatEvent) => {
    if (event.type === "message") {
      setThread(current => current.messages.some(message => message.id === event.id) ? current
        : { ...current, messages: [...current.messages, { id: event.id, side: event.side, sender: event.sender, team: event.side === "staff" && side === "player", body: event.body, createdAt: event.createdAt, mine: !!event.mine, deleted: false }] });
      if (!event.mine) void read();
    } else if (event.type === "deleted") {
      setThread(current => ({ ...current, messages: current.messages.map(message => message.id === event.id ? { ...message, body: "", deleted: true } : message) }));
    } else if (event.type === "changed") void load();
  };
  const socket = useChatSocket(gone ? null : `group:${id}`, onEvent);
  usePoll(load, socket !== "open" && !gone);

  async function submit() {
    setSending(true); setError("");
    const result = await send(base, json({ body: draft }), "The message could not be sent. Try again.");
    setSending(false);
    if (!result.ok) { setError(result.error); return; }
    const message = result.body.message as GroupMessage;
    setDraft(""); setThread(current => current.messages.some(item => item.id === message.id) ? current : { ...current, messages: [...current.messages, message] });
  }
  async function act(run: () => Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string }>, done: string) {
    setBusy(true); setDialogError("");
    const result = await run();
    setBusy(false);
    if (!result.ok) { setDialogError(result.error); return false; }
    toast(done, { tone: "success" }); setDialog(null); void load();
    return true;
  }
  async function removeMessage(messageId: string) {
    const ok = await act(() => send(`${base}/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" }, "The message could not be deleted. Try again."), "Message deleted.");
    if (ok) setThread(current => ({ ...current, messages: current.messages.map(message => message.id === messageId ? { ...message, body: "", deleted: true } : message) }));
  }

  const end = useBottom(thread.messages.length), group = thread.group;
  const listHref = side === "staff" ? "/messages" : "/player/messages";
  return (
    <div className="admin-grid ds-messages-page">
      <div className="ds-messages-page__head">
        <h1 className="ds-messages-page__title">{group.name}</h1>
        <div className="ds-messages-page__links">
          <Link href={listHref} className={buttonClass({ variant: "secondary", size: "small" })}>All messages</Link>
          {side === "staff" && <Button size="small" variant="secondary" icon="group" onClick={() => { setDialogError(""); setDialog("members"); }}>Members</Button>}
          {canManage && <Button size="small" variant="secondary" icon="edit" onClick={() => { setDialogError(""); setDialog("rename"); }}>Rename</Button>}
          {canManage && <Button size="small" variant="secondary" icon="archive" onClick={() => { setDialogError(""); setDialog("archive"); }}>{group.archived ? "Restore" : "Archive"}</Button>}
        </div>
      </div>
      <p className="ds-messages-page__hint">
        {players(group.memberCount)} + {TEAM_NAME}{group.archived && <> · <Badge muted>Archived</Badge></>}
        {side === "staff" ? " · Players see your messages as from the FXP team." : " · The FXP team reads every group. Phone numbers, emails and social media handles cannot be shared here."}
      </p>
      <MessageThread items={groupItems(thread.messages, side, zone)} label={`Messages in ${group.name}`} empty="No messages yet. Say hello below."
        onDelete={gone || (side === "player" && group.archived) ? undefined : messageId => { setDialogError(""); setDialog({ delete: messageId }); }} />
      <div ref={end} />
      {gone ? <Alert tone="info">You are no longer in this group.</Alert>
        : group.archived ? <Alert tone="info">This group is archived, so it is read only.</Alert>
          : side === "player" && group.muted ? <Alert tone="info">You are muted in this group, so you can read but not post.</Alert>
            : <MessageComposer value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void submit()} sending={sending} error={error} maxLength={MESSAGE_MAX}
              label={`Message to ${group.name}`} placeholder={side === "staff" ? "Write to the group as the FXP team" : "Write to the group"} />}

      {dialog && typeof dialog === "object" && (
        <ConfirmModal open title="Delete this message?" description="Everyone in the group will see “Message deleted” in its place. This cannot be undone." tone="danger" confirmLabel="Delete"
          busy={busy} error={dialogError} onConfirm={() => void removeMessage(dialog.delete)} onClose={() => setDialog(null)} />
      )}
      {dialog === "rename" && (
        <PromptModal open title="Rename the group" label="Group name" initialValue={group.name} maxLength={GROUP_NAME_MAX} confirmLabel="Rename" busy={busy} error={dialogError}
          onSubmit={name => void act(() => send(base, { ...json({ name }), method: "PATCH" }, "The group could not be renamed. Try again."), "Group renamed.")} onClose={() => setDialog(null)} />
      )}
      {dialog === "archive" && (
        <ConfirmModal open title={group.archived ? "Restore this group?" : "Archive this group?"} confirmLabel={group.archived ? "Restore" : "Archive"} busy={busy} error={dialogError}
          description={group.archived ? "Members can post again, and it shows in the list again." : "It becomes read only and is hidden from the list unless Archived groups is open. You can restore it."}
          onConfirm={() => void act(() => send(base, { ...json({ archived: !group.archived }), method: "PATCH" }, "The group could not be changed. Try again."), group.archived ? "Group restored." : "Group archived.")}
          onClose={() => setDialog(null)} />
      )}
      {dialog === "members" && side === "staff" && (
        <MembersModal groupId={id} members={members} canManage={canManage} options={options} archived={group.archived} onChanged={() => void load()} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

/* ---------- Members, the picker and a new group ---------- */

/** Searches active players for the picker (250 ms after typing stops). */
function useCandidates(query: string, groupId?: string) {
  const [results, setResults] = useState<PickerPerson[]>([]), [searching, setSearching] = useState(false);
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/messages/groups/candidates?q=${encodeURIComponent(text)}${groupId ? `&group=${encodeURIComponent(groupId)}` : ""}`, { cache: "no-store", signal: controller.signal });
        const body = response.ok ? await response.json() as { players: Candidate[] } : { players: [] };
        setResults(body.players.map(player => ({ id: player.accountId, name: player.name, detail: player.member ? "Already in the group" : player.email, disabled: player.member })));
      } catch { /* aborted or offline: keep the last results */ }
      finally { if (!controller.signal.aborted) setSearching(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, groupId]);
  return { results, searching };
}

function audienceChoices(options: AudienceOptions) {
  return [
    { value: "live", label: `All live players (${players(options.live)})` },
    ...options.windows.map(item => ({ value: `window:${item.value}`, label: `Players for ${windowLabel(item.value)} (${players(item.count)})` })),
    ...options.stages.map(item => ({ value: `stage:${item.stage}`, label: `Stage ${item.stage}: ${stageName(item.stage as StageNumber)} (${players(item.count)})` })),
  ];
}
const audienceOf = (choice: string) => {
  const [kind, value] = choice.split(":");
  return kind === "window" ? { kind, window: value } : kind === "stage" ? { kind, stage: Number(value) } : { kind: "live" };
};

function MembersModal({ groupId, members, canManage, options, archived, onChanged, onClose }: {
  groupId: string; members: GroupMemberRow[]; canManage: boolean; options: AudienceOptions | null; archived: boolean; onChanged: () => void; onClose: () => void;
}) {
  const { toast } = useToast(), base = `/api/messages/groups/${encodeURIComponent(groupId)}/members`;
  const [query, setQuery] = useState(""), [picked, setPicked] = useState<PickerPerson[]>([]), [choice, setChoice] = useState(""), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<GroupMemberRow | null>(null);
  const { results, searching } = useCandidates(query, groupId);
  async function run(key: string, url: string, init: RequestInit, done: string, fallback: string) {
    setBusy(key); setError("");
    const result = await send(url, init, fallback);
    setBusy("");
    if (!result.ok) { setError(result.error); return false; }
    toast(done, { tone: "success" }); onChanged();
    return result.body;
  }
  const room = GROUP_MAX_MEMBERS - members.length;
  return (
    <Modal open onClose={onClose} title="Members" size="lg" description={`${players(members.length)} of at most ${GROUP_MAX_MEMBERS}. The FXP team is in every group. A muted player reads but cannot post.`}>
      <div className="fxp-stack">
        <GroupMemberList members={members.map(member => ({ id: member.accountId, name: member.name, detail: member.email, muted: member.muted }))} busy={busy}
          onMute={(member, muted) => void run(member.id, base, { ...json({ accountId: member.id, muted }), method: "PATCH" }, muted ? `${member.name} is muted.` : `${member.name} can post again.`, "The player could not be changed. Try again.")}
          onRemove={canManage ? member => setConfirmRemove(members.find(row => row.accountId === member.id) ?? null) : undefined} />
        {canManage && !archived && (
          <>
            <FormField label="Add players by name">
              <MemberPicker query={query} onQuery={setQuery} results={results} searching={searching} picked={picked} max={room}
                onPick={person => setPicked(current => [...current, person])} onUnpick={id => setPicked(current => current.filter(person => person.id !== id))} />
            </FormField>
            <div className="ds-messages-announce__actions">
              <Button icon="user-plus" disabled={!picked.length} loading={busy === "picked"} onClick={async () => {
                const ok = await run("picked", base, json({ accountIds: picked.map(person => person.id) }), `${players(picked.length)} added.`, "The players could not be added. Try again.");
                if (ok) { setPicked([]); setQuery(""); }
              }}>Add {picked.length ? players(picked.length) : "players"}</Button>
            </div>
            {options && (
              <FormField label="Or add a whole window or stage" help="The players in it now are added once; players who join it later are not added.">
                <Dropdown value={choice} onChange={setChoice} options={audienceChoices(options)} placeholder="Choose a window or stage" aria-label="Window or stage" />
              </FormField>
            )}
            {options && <div className="ds-messages-announce__actions"><Button variant="secondary" icon="group" disabled={!choice} loading={busy === "audience"}
              onClick={() => void run("audience", base, json({ audience: audienceOf(choice) }), "Players added.", "The players could not be added. Try again.")}>Add these players</Button></div>}
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      {confirmRemove && (
        <ConfirmModal open title={`Remove ${confirmRemove.name}?`} tone="danger" confirmLabel="Remove" busy={busy === confirmRemove.accountId}
          description="They lose all access to this group at once, its history included." onClose={() => setConfirmRemove(null)}
          onConfirm={async () => { if (await run(confirmRemove.accountId, `${base}?accountId=${encodeURIComponent(confirmRemove.accountId)}`, { method: "DELETE" }, `${confirmRemove.name} removed.`, "The player could not be removed. Try again.")) setConfirmRemove(null); }} />
      )}
    </Modal>
  );
}

function NewGroupModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(""), [query, setQuery] = useState(""), [picked, setPicked] = useState<PickerPerson[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { results, searching } = useCandidates(query);
  async function create() {
    setBusy(true); setError("");
    const result = await send("/api/messages/groups", json({ name, accountIds: picked.map(person => person.id) }), "The group could not be created. Try again.");
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    router.push(staffGroupHref(String(result.body.id)));
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title="New group" size="lg" description="Players are added at once, see the whole history and get one notice. You can add a window or stage from Members later.">
      <form className="fxp-stack" onSubmit={event => { event.preventDefault(); if (name.trim() && !busy) void create(); }}>
        <FormField label="Group name" help={`Up to ${GROUP_NAME_MAX} characters, for example “January 2027 intake”.`}>
          <Input type="text" value={name} maxLength={GROUP_NAME_MAX} autoComplete="off" autoFocus onChange={event => setName(event.target.value)} />
        </FormField>
        <FormField label="Players">
          <MemberPicker query={query} onQuery={setQuery} results={results} searching={searching} picked={picked} max={GROUP_MAX_MEMBERS}
            onPick={person => setPicked(current => [...current, person])} onUnpick={id => setPicked(current => current.filter(person => person.id !== id))} />
        </FormField>
        {error && <Alert tone="error">{error}</Alert>}
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" icon="group" loading={busy} disabled={!name.trim()}>Create group</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
