"use client";
import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Button, Icon, MemberPicker, Modal, SearchField, ThreadList, ThreadListSkeleton, TwoPaneLayout } from "@fxp/design-system";
import type { ThreadListItem } from "@fxp/design-system";
import { useRouter } from "@/lib/router";
import { directConversation } from "@/lib/inbox-rows";
import { STAFF_MESSAGES_HREF, messageTime, senderBadge, staffThreadHref } from "@/lib/messages";
import type { ConversationRow } from "@/server/group-messages";
import type { InboxRow } from "@/server/messages";
import type { InboxHub } from "@/lib/inbox-live";
import { useInboxEvents } from "./inbox-live";
import { NavLink } from "./nav-link";
import { NewGroupModal, useCandidates } from "./group-messages";
import { usePoll, useZone } from "./messages";
import { PICKER_SEARCH_CAP } from "@/lib/search-term";

/**
 * Issue #419: the team's Messages page as two panes in the portal shell. The list (search, New message, New group for admins with messages.groups, the Announcements row and
 * the conversations with an unread count each) sits beside the open conversation: /messages (nothing open), /messages/<player>, /messages/groups/<group> and
 * /messages/announcements. From 1024 px the list takes one third; below, one pane at a time with a back link. The list reloads every 30 s (#266); with messages_v2 on it
 * also reloads on a live "changed" or "unread" event (#375; #533: from the page's shared inbox socket, with no page refresh) and lists groups, and ?archived=1 lists the archived
 * groups. Its links do not prefetch (#533). Issue #540: the list and the newest announcement stream in (a placeholder shaped like the list holds their place), and the
 * archived groups load when ?archived=1 opens.
 */
/** Issue #438: the tag on the row of a player the payment gate still holds, so the team can put payment help first. */
export const PAYMENT_PENDING = "Payment pending";
export const ANNOUNCEMENTS_HREF = `${STAFF_MESSAGES_HREF}/announcements`;
type Latest = { body: string; createdAt: string } | null;

/** One row of the list: a player thread or a group. Issue #438: a player the payment gate still holds has the "Payment pending" tag after the name. */
export function conversationListItem(row: ConversationRow, { archived, zone, pathname }: { archived: boolean; zone: string; pathname: string }): ThreadListItem {
  return {
    key: row.key, name: row.name, preview: row.preview, time: row.lastAt ? messageTime(row.lastAt, zone) : "", dateTime: row.lastAt, unreadCount: row.unread ? Math.max(1, row.unreadCount) : 0,
    href: archived ? `${row.href}?archived=1` : row.href, current: decoded(row.href) === pathname, archived: row.archived, ...(row.paymentPending ? { meta: PAYMENT_PENDING } : {}),
    // Issue #604: the badge of who wrote the newest message (a Player or a Guardian); none when the team wrote it.
    ...(row.kind === "direct" && senderBadge(row.lastRole) ? { badge: senderBadge(row.lastRole) } : {}),
    ...(row.kind === "group" ? { icon: "group" as const, iconLabel: "Group" } : {}),
  };
}
const decoded = (path: string) => { try { return decodeURIComponent(path); } catch { return path; } };
const matches = (item: ThreadListItem, text: string) => !text || `${item.name}\n${item.preview}`.toLocaleLowerCase().includes(text);

export function StaffMessagesShell({ initial, live, canManage, latest, children }: {
  /** The conversations (messages_v2 off: the player threads only), streamed. */ initial: Promise<ConversationRow[]>;
  /** messages_v2 on: groups and the live socket. */ live: boolean; /** Admins with messages.groups (messages_v2 on): New group. */ canManage: boolean;
  /** The newest announcement, for the Announcements row, streamed. */ latest: Promise<Latest>; children: ReactNode;
}) {
  const pathname = decoded(usePathname() ?? STAFF_MESSAGES_HREF), params = useSearchParams();
  const archived = live && params?.get("archived") === "1";
  const active = pathname.replace(/\/$/, "") !== STAFF_MESSAGES_HREF;
  const [query, setQuery] = useState(""), [dialog, setDialog] = useState<null | "message" | "group">(null);
  const listHref = archived ? `${STAFF_MESSAGES_HREF}?archived=1` : STAFF_MESSAGES_HREF;

  const listHeader = (
    <>
      {!active && <h1 className="sr-only">{archived ? "Archived groups" : "Messages"}</h1>}
      <SearchField value={query} onChange={setQuery} label="Search conversations" placeholder="Search" shortcut={null} variant="outline" />
      {canManage && !archived && (
        <Button type="button" variant="secondary" className="ds-two-pane__icon-btn" aria-label="New group" title="New group" onClick={() => setDialog("group")}>
          <Icon name="group" size={18} />
        </Button>
      )}
      <Button type="button" variant="secondary" className="ds-two-pane__icon-btn" aria-label="New message" title="New message" onClick={() => setDialog("message")}>
        <Icon name="new-message" size={18} />
      </Button>
    </>
  );
  const listFooter = live ? (
    <NavLink href={archived ? STAFF_MESSAGES_HREF : `${STAFF_MESSAGES_HREF}?archived=1`} className="staff-inbox__filter">
      <Icon name={archived ? "arrow-left" : "archive"} size={16} />{archived ? "Active conversations" : "Archived groups"}
    </NavLink>
  ) : undefined;
  // Issue #540 (PRD #535): the header, the search and the buttons paint at once; the list streams in behind a placeholder shaped like it.
  const list = (
    <>
      {archived && <p className="staff-inbox__hint">Archived groups are read only.</p>}
      <Suspense fallback={<ThreadListSkeleton label="Loading conversations" />}>
        <ConversationList initial={initial} latest={latest} live={live} archived={archived} pathname={pathname} query={query} />
      </Suspense>
    </>
  );
  return (
    <>
      <TwoPaneLayout list={list} listHeader={listHeader} listFooter={listFooter} active={active} listLabel="Conversations" mainLabel="Conversation"
        back={<NavLink href={listHref}><Icon name="arrow-left" size={16} />{archived ? "Archived groups" : "All conversations"}</NavLink>}>
        {children}
      </TwoPaneLayout>
      {dialog === "message" && <NewMessageModal onClose={() => setDialog(null)} />}
      {dialog === "group" && <NewGroupModal onClose={() => setDialog(null)} />}
    </>
  );
}

/**
 * The conversation list, once the server's rows arrive. Issue #540 (PRD #535, decision 7): the archived groups (?archived=1, messages_v2 on) are not read with the page; they
 * load when that view opens, behind the same placeholder. The list reloads every 30 s (#266) and on a live event (#375, #533) for the view it shows.
 */
function ConversationList({ initial, latest, live, archived, pathname, query }: {
  initial: Promise<ConversationRow[]>; latest: Promise<Latest>; live: boolean; archived: boolean; pathname: string; query: string;
}) {
  const initialRows = use(initial), latestRow = use(latest), zone = useZone();
  const [rows, setRows] = useState<ConversationRow[] | null>(archived ? null : initialRows);
  // The view on screen, so an answer for the other view (the user moved on) is dropped.
  const view = useRef(archived);
  view.current = archived;
  // A server refresh (after a read, a new announcement) or back from ?archived=1: take the server's rows at once.
  useEffect(() => { if (!archived) setRows(initialRows); }, [archived, initialRows]);
  const hub = useRef<InboxHub | null>(null);
  const load = useCallback(async () => {
    const response = await fetch(live ? `/api/messages/conversations${archived ? "?archived=1" : ""}` : "/api/messages", { cache: "no-store" }).catch(() => null);
    if (!response?.ok || view.current !== archived) return;
    const body = await response.json() as { conversations?: ConversationRow[]; threads?: InboxRow[]; unread?: number };
    if (view.current !== archived) return;
    setRows(live ? body.conversations ?? [] : (body.threads ?? []).map(directConversation));
    // Issue #533: the answer carries the team's unread count, so the badge follows it without a request of its own.
    if (typeof body.unread === "number") hub.current?.setUnread(body.unread);
  }, [live, archived]);
  // Opening ?archived=1: read the archived groups now (they are not in the page).
  useEffect(() => { if (archived) { setRows(null); void load(); } }, [archived, load]);
  // Issue #375, #533: the page's shared inbox socket. An event reloads this list only (one JSON request), never the whole page; for "changed" this list's answer is the count.
  hub.current = useInboxEvents(live, event => {
    if (event.type !== "unread" && event.type !== "changed") return;
    void load();
    return event.type === "changed";
  });
  usePoll(load);

  const items = useMemo(() => {
    const listed = (rows ?? []).map(row => conversationListItem(row, { archived, zone, pathname }));
    const announcements: ThreadListItem = {
      key: "announcements", name: "Announcements", preview: latestRow?.body.replace(/\s+/g, " ") ?? "No announcements yet.", time: latestRow ? messageTime(latestRow.createdAt, zone) : "",
      dateTime: latestRow?.createdAt ?? "", unreadCount: 0, href: ANNOUNCEMENTS_HREF, current: pathname === ANNOUNCEMENTS_HREF, icon: "megaphone", iconLabel: "Announcements",
    };
    return archived ? listed : [announcements, ...listed];
  }, [rows, archived, zone, pathname, latestRow]);
  if (rows === null) return <ThreadListSkeleton label="Loading archived groups" />;
  const text = query.trim().toLocaleLowerCase(), shown = items.filter(item => matches(item, text));
  return (
    <ThreadList items={shown} label={archived ? "Archived groups" : "Conversations"}
      empty={text ? `No conversation matches “${query.trim()}”.` : archived ? "No archived groups." : "No conversations yet. Start one with New message."}
      link={(item, content, props) => <NavLink href={item.href} {...props}>{content}</NavLink>} />
  );
}

/** New message: find an active player by name or email and open their thread (nothing is sent until the reply box is used). */
function NewMessageModal({ onClose }: { onClose: () => void }) {
  const router = useRouter(), [query, setQuery] = useState("");
  const { results, searching } = useCandidates(query, undefined, "/api/messages/players");
  return (
    <Modal open onClose={onClose} title="New message" size="lg" description="Find a player by name or email. Their conversation opens; nothing is sent until you write and press Send.">
      <MemberPicker maxLength={PICKER_SEARCH_CAP} query={query} onQuery={setQuery} results={results} searching={searching} picked={[]} pickLabel="Message" pickIcon="messages"
        onPick={person => { onClose(); router.push(staffThreadHref(person.id)); }} onUnpick={() => undefined} empty="No active player matches." />
    </Modal>
  );
}
