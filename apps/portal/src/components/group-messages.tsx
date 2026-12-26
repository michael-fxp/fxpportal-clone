"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "@/lib/router";
import {
  Alert, AnnouncementCard, Badge, Button, ChatHeader, ChatPane, ConfirmModal, ConversationList, ConversationTitle, Dropdown, FormField, GroupMemberList, Icon, Input, MemberPicker, MessageBox, MessageComposer,
  MessageThread, Modal, ModalFooter, PromptModal, buttonClass, useToast,
} from "@fxp/design-system";
import type { ActionMenuItem, ConversationItem, PickerPerson } from "@fxp/design-system";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import {
  GROUP_MAX_MEMBERS, GROUP_NAME_MAX, MESSAGE_MAX, PLAYER_TEAM_NAME, TEAM_NAME, playerChatItems, playerMessageTime, playerPreview, reloadsWithSocket, staffGroupChatItems, staffGroupHref,
} from "@/lib/messages";
import { failureMessage } from "@/lib/http";
import { windowLabel } from "@/lib/pathway";
import { stageName } from "@/lib/player-stage";
import type { StageNumber } from "@/lib/player-stage";
import type { SupportContext } from "@/lib/messages";
import type { AudienceOptions, PlayerMessages, ThreadMessage } from "@/server/messages";
import type { Candidate, ConversationRow, GroupMemberRow, GroupMessage, GroupThread } from "@/server/group-messages";
import { useChatSocket } from "./chat-socket";
import { useCrumbTitle } from "./crumb-title";
import { useAfterRead, useInboxEvents } from "./inbox-live";
import { NavLink } from "./nav-link";
import { ChatMenu, OFFLINE, markRead, players, post, useBottom, useNow, usePoll, useZone } from "./messages";
import { PICKER_SEARCH_CAP } from "@/lib/search-term";

/**
 * Issue #375: the messaging screens with the messages_v2 switch on. One mixed list of 1:1 threads and groups for the team and for each player, the player's thread with the
 * FXP team on its own page, and one group screen for both sides (the same thread component as 1:1). Each open conversation has a live socket; its 30 s reload (#266) runs
 * only while the socket is closed. Lists keep their 30 s reload and also reload on a live "changed" or "unread" event (issue #533: from the page's shared inbox socket, with
 * no page refresh). Names: a player sees staff as "FXP team" (gold
 * badge) and other players by first name; the team sees real names.
 * Issue #563: the player's screens in the dark-and-gold look (the DS `player` variants): the team as "FUTXPERFORM Team" with its seal, times as "Dec 15, 05:51 AM", the
 * thread in its own scrolling box with day lines and the "Seen" receipt (the team's read time, `staffReadAt`).
 */
const json = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
async function send(url: string, init: RequestInit, fallback: string): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, init);
    if (!response.ok) return { ok: false, error: await failureMessage(response, fallback) };
    return { ok: true, body: await response.json() as Record<string, unknown> };
  } catch { return { ok: false, error: OFFLINE }; }
}
/** Issue #563: the player's list rows: the team thread as "FUTXPERFORM Team", the player's time format, no meta line. */
export const playerConversationItems = (rows: readonly ConversationRow[], zone: string): ConversationItem[] => rows.map(row => ({
  key: row.key, kind: row.kind, name: row.kind === "direct" ? PLAYER_TEAM_NAME : row.name, preview: playerPreview(row.preview), time: row.lastAt ? playerMessageTime(row.lastAt, zone) : "",
  dateTime: row.lastAt, unread: row.unread, href: row.href, archived: row.archived,
}));
/** Keeps the newest message in view inside the thread's own box (`MessageBox`): on open and whenever a message is added. The page itself does not scroll. */
function useBoxEnd(count: number) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const element = box.current; if (element) element.scrollTop = element.scrollHeight; }, [count]);
  return box;
}
/** A throttled server refresh: only the fallback of `useAfterRead` when the page has no shared inbox socket (issue #533: never on a live event). */
function useRefreshSoon() {
  const router = useRouter(), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(() => { if (!timer.current) timer.current = setTimeout(() => { timer.current = undefined; router.refresh(); }, 1500); }, [router]);
}
/** After a read, the Messages badge follows: the shared inbox's light count read (issue #533), else the throttled server refresh. */
function useBadgeAfterRead() {
  return useAfterRead(useRefreshSoon());
}

/* ---------- Lists ---------- */

export function PlayerConversationsView({ initial, data }: { initial: ConversationRow[]; data: PlayerMessages }) {
  const zone = useZone(), refresh = useBadgeAfterRead();
  const [rows, setRows] = useState(initial);
  // Seeing the announcements reads them (the thread with the team is read on its own page).
  useEffect(() => { if (data.announcements.some(item => !item.read)) void markRead("/api/player/messages/read?scope=announcements").then(ok => { if (ok) refresh(); }); }, [data.announcements, refresh]);
  const load = useCallback(async () => {
    const response = await fetch("/api/player/messages/conversations", { cache: "no-store" }).catch(() => null);
    if (response?.ok) setRows((await response.json() as { conversations: ConversationRow[] }).conversations);
  }, []);
  // Issue #533: the page's shared inbox socket reloads this list (one JSON request); the badge takes the event's count, or reads it for "changed". No page refresh.
  useInboxEvents(true, event => { if (event.type === "unread" || event.type === "changed") void load(); });
  usePoll(load);
  return (
    <div className="admin-grid ds-messages-page ds-messages-page--player">
      {data.announcements.length > 0 && (
        <section aria-labelledby="announcements-title" className="ds-messages-page__announcements">
          <h2 id="announcements-title" className="ds-messages-page__eyebrow">Announcements</h2>
          {data.announcements.map(item => <AnnouncementCard key={item.id} compact body={item.body} time={playerMessageTime(item.createdAt, zone)} dateTime={item.createdAt} unread={!item.read} />)}
        </section>
      )}
      <section aria-labelledby="conversations-title" className="ds-messages-page__section">
        <h1 id="conversations-title" className="ds-messages-page__title ds-display">Messages</h1>
        <ConversationList variant="player" items={playerConversationItems(rows, zone)} label="Your conversations" link={(item, content, props) => <NavLink href={item.href} {...props}>{content}</NavLink>} />
      </section>
    </div>
  );
}

/* ---------- The player's thread with the FXP team (its own page with messages_v2) ---------- */

/**
 * Issue #438: with `support_messaging` on this page is also where the "Message the team" links land. `live` false (messages_v2 off): no socket, the 30-second reload. `prefill` is
 * the one editable sentence the composer starts with and `context` the screen the link came from, stored with the first message sent here. `back` (a player the payment gate holds):
 * the way back to the payment.
 */
export function PlayerTeamThreadView({ initial, accountId, live = true, context = null, prefill = "", note = "", back = null }: { initial: Omit<PlayerMessages, "announcements">; accountId: string; live?: boolean;
  context?: SupportContext | null; prefill?: string; /** Issue #794: why the composer is empty. */ note?: string; back?: { href: string; label: string } | null }) {
  const zone = useZone(), refresh = useBadgeAfterRead();
  const [messages, setMessages] = useState(initial.messages), [draft, setDraft] = useState(prefill), [error, setError] = useState(""), [sending, setSending] = useState(false);
  const sentFrom = useRef(context);
  const [staffReadAt, setStaffReadAt] = useState(initial.staffReadAt);
  const read = useCallback(async () => { if (await markRead("/api/player/messages/read")) refresh(); }, [refresh]);
  useEffect(() => { void read(); }, [read]);
  const add = (message: ThreadMessage) => setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message]);
  const socket = useChatSocket(live ? `dm:${accountId}` : null, event => {
    if (event.type !== "message") return;
    add({ id: event.id, side: event.side, role: event.role ?? event.side, sender: event.side === "staff" ? TEAM_NAME : event.mine ? "You" : event.sender, body: event.body, createdAt: event.createdAt, mine: !!event.mine });
    if (event.side === "staff") void read();
  });
  usePoll(async () => {
    const response = await fetch("/api/player/messages", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const next = await response.json() as PlayerMessages;
    setStaffReadAt(next.staffReadAt ?? null);
    if (next.messages.at(-1)?.id !== messages.at(-1)?.id) { setMessages(next.messages); void read(); }
  }, reloadsWithSocket(socket));
  async function submit() {
    setSending(true); setError("");
    const result = await post("/api/player/messages", { body: draft, ...(sentFrom.current ? { context: sentFrom.current } : {}) });
    setSending(false);
    if (!result.ok) { setError(result.error); return; }
    sentFrom.current = null;
    setDraft(""); add(result.message);
  }
  const box = useBoxEnd(messages.length), now = useNow(messages);
  const items = playerChatItems(messages.map(message => ({ ...message, mine: message.mine ?? message.side === "player", team: message.side === "staff" })), staffReadAt, zone, now);
  return (
    <div className="admin-grid ds-messages-page ds-messages-page--player">
      {back && <NavLink className={buttonClass({ variant: "secondary", size: "small" })} href={back.href}><Icon name="arrow-left" size={16} /> {back.label}</NavLink>}
      <ConversationTitle name={PLAYER_TEAM_NAME} verified />
      <MessageBox ref={box} label={`Your messages with the ${PLAYER_TEAM_NAME}`}>
        <MessageThread variant="player" items={items} label={`Your messages with the ${PLAYER_TEAM_NAME}`} empty={`No messages yet. Ask the ${PLAYER_TEAM_NAME} anything about your journey.`} />
      </MessageBox>
      <MessageComposer variant="player" value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void submit()} sending={sending} error={error} maxLength={MESSAGE_MAX}
        label={`Message to the ${PLAYER_TEAM_NAME}`} placeholder={`Write to the ${PLAYER_TEAM_NAME}`} />
      {note && <Alert tone="warning">{note}</Alert>}
    </div>
  );
}

/* ---------- One group, for the team and for its players ---------- */

export function GroupThreadView({ initial, side, members: initialMembers = [], canManage = false, options = null }: {
  initial: GroupThread; side: "player" | "staff"; /** Staff: the members. */ members?: GroupMemberRow[]; /** Admins with messages.groups. */ canManage?: boolean; options?: AudienceOptions | null;
}) {
  const zone = useZone(), refresh = useBadgeAfterRead(), { toast } = useToast(), id = initial.group.id;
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
    setThread({ group: next.group, messages: next.messages, staffReadAt: next.staffReadAt ?? null });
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
  usePoll(load, reloadsWithSocket(socket) && !gone);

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

  const end = useBottom(side === "staff" ? thread.messages.length : 0), box = useBoxEnd(thread.messages.length), group = thread.group, now = useNow(thread);
  const open = (next: "members" | "rename" | "archive") => () => { setDialogError(""); setDialog(next); };
  const dialogs = (
    <>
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
    </>
  );
  const onDelete = gone || (side === "player" && group.archived) ? undefined : (messageId: string) => { setDialogError(""); setDialog({ delete: messageId }); };

  // Issue #420: the team's chat pane: the header with the member count and the group's actions in its menu (Members for the team; Rename and Archive or Restore for admins).
  if (side === "staff") {
    const menu: ActionMenuItem[] = [
      { label: "Members", icon: "group", onSelect: open("members") },
      ...(canManage ? [{ label: "Rename", icon: "edit" as const, onSelect: open("rename") }, { label: group.archived ? "Restore" : "Archive", icon: group.archived ? "renew" as const : "archive" as const, onSelect: open("archive") }] : []),
    ];
    return (
      <>
        <ChatPane label={`Messages in ${group.name}`}
          header={<ChatHeader name={group.name} icon="group" iconLabel="Group" meta={<>{players(group.memberCount)} + {TEAM_NAME}{group.archived && <Badge muted>Archived</Badge>}</>} actions={<ChatMenu items={menu} />} />}
          footer={gone ? <Alert tone="info">You are no longer in this group.</Alert>
            : group.archived ? <Alert tone="info">This group is archived, so it is read only.</Alert>
              : <>
                  <MessageComposer variant="chat" value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void submit()} sending={sending} error={error} maxLength={MESSAGE_MAX}
                    label={`Message to ${group.name}`} placeholder="Type message" />
                  <p className="ds-chat-pane__note">Players see your messages as from the FXP team.</p>
                </>}>
          <MessageThread variant="chat" items={staffGroupChatItems(thread.messages, zone, now)} label={`Messages in ${group.name}`} empty="No messages yet. Say hello below." onDelete={onDelete} />
          <div ref={end} />
        </ChatPane>
        {dialogs}
      </>
    );
  }
  // Issue #563: the player's group in the dark-and-gold look: the name in capitals (no seal), the thread in its own box, the composer or the reason it is not there.
  return (
    <div className="admin-grid ds-messages-page ds-messages-page--player ds-messages-page--group">
      <ConversationTitle name={group.name} meta={<>{players(group.memberCount)} + {PLAYER_TEAM_NAME}{group.archived && <Badge muted>Archived</Badge>}</>} />
      <MessageBox ref={box} label={`Messages in ${group.name}`}>
        <MessageThread variant="player" items={playerChatItems(thread.messages.map(message => ({ ...message, canDelete: message.mine })), thread.staffReadAt, zone, now)}
          label={`Messages in ${group.name}`} empty="No messages yet. Say hello below." onDelete={onDelete} />
      </MessageBox>
      {gone ? <Alert tone="info">You are no longer in this group.</Alert>
        : group.archived ? <Alert tone="info">This group is archived, so it is read only.</Alert>
          : group.muted ? <Alert tone="info">You are muted in this group, so you can read but not post.</Alert>
            : <MessageComposer variant="player" value={draft} onChange={value => { setDraft(value); setError(""); }} onSend={() => void submit()} sending={sending} error={error} maxLength={MESSAGE_MAX}
              label={`Message to ${group.name}`} placeholder={`Write to ${group.name}`} />}
      <p className="ds-messages-page__hint">The {PLAYER_TEAM_NAME} reads every group. No phone numbers, emails or social media handles here.</p>
      {dialogs}
    </div>
  );
}

/* ---------- Members, the picker and a new group ---------- */

/** Searches active players for the picker (250 ms after typing stops). Issue #419: `endpoint` /api/messages/players is the staff inbox's New message search. */
export function useCandidates(query: string, groupId?: string, endpoint = "/api/messages/groups/candidates") {
  const [results, setResults] = useState<PickerPerson[]>([]), [searching, setSearching] = useState(false);
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${endpoint}?q=${encodeURIComponent(text)}${groupId ? `&group=${encodeURIComponent(groupId)}` : ""}`, { cache: "no-store", signal: controller.signal });
        const body = response.ok ? await response.json() as { players: (Omit<Candidate, "member"> & { member?: boolean })[] } : { players: [] };
        setResults(body.players.map(player => ({ id: player.accountId, name: player.name, detail: player.member ? "Already in the group" : player.email, disabled: !!player.member })));
      } catch { /* aborted or offline: keep the last results */ }
      finally { if (!controller.signal.aborted) setSearching(false); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, groupId, endpoint]);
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
              <MemberPicker maxLength={PICKER_SEARCH_CAP} query={query} onQuery={setQuery} results={results} searching={searching} picked={picked} max={room}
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

/** Issue #375: an admin makes a group (name and players), then opens it. Issue #419: opened from the staff inbox's list pane. */
export function NewGroupModal({ onClose }: { onClose: () => void }) {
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
        <FormField label="Group name" help={`Up to ${GROUP_NAME_MAX} characters, for example “Early 2027 intake”.`}>
          <Input type="text" value={name} maxLength={GROUP_NAME_MAX} autoComplete="off" autoFocus onChange={event => setName(event.target.value)} />
        </FormField>
        <FormField label="Players">
          <MemberPicker maxLength={PICKER_SEARCH_CAP} query={query} onQuery={setQuery} results={results} searching={searching} picked={picked} max={GROUP_MAX_MEMBERS}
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
