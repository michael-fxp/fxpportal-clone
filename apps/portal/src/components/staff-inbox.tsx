"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Button, Icon, MemberPicker, Modal, SearchField, ThreadList, TwoPaneLayout } from "@fxp/design-system";
import type { ThreadListItem } from "@fxp/design-system";
import { useRouter } from "@/lib/router";
import { directConversation } from "@/lib/inbox-rows";
import { STAFF_MESSAGES_HREF, messageTime, staffThreadHref } from "@/lib/messages";
import type { ConversationRow } from "@/server/group-messages";
import type { InboxRow } from "@/server/messages";
import { useChatSocket } from "./chat-socket";
import { NewGroupModal, useCandidates } from "./group-messages";
import { usePoll, useZone } from "./messages";

/**
 * Issue #419: the team's Messages page as two panes in the portal shell. The list (search, New message, New group for admins with messages.groups, the Announcements row and
 * the conversations with an unread count each) sits beside the open conversation: /messages (nothing open), /messages/<player>, /messages/groups/<group> and
 * /messages/announcements. From 1024 px the list takes one third; below, one pane at a time with a back link. The list reloads every 30 s (#266); with messages_v2 on it
 * also reloads on a live "changed" or "unread" event (#375) and lists groups, and ?archived=1 lists the archived groups.
 */
export const ANNOUNCEMENTS_HREF = `${STAFF_MESSAGES_HREF}/announcements`;
type Latest = { body: string; createdAt: string } | null;

const decoded = (path: string) => { try { return decodeURIComponent(path); } catch { return path; } };
const matches = (item: ThreadListItem, text: string) => !text || `${item.name}\n${item.preview}`.toLocaleLowerCase().includes(text);

export function StaffMessagesShell({ initial, archivedInitial, live, canManage, latest, children }: {
  /** The conversations (messages_v2 off: the player threads only). */ initial: ConversationRow[]; /** messages_v2 on: the archived groups, for ?archived=1. */ archivedInitial: ConversationRow[];
  /** messages_v2 on: groups and the live socket. */ live: boolean; /** Admins with messages.groups (messages_v2 on): New group. */ canManage: boolean;
  /** The newest announcement, for the Announcements row. */ latest: Latest; children: ReactNode;
}) {
  const pathname = decoded(usePathname() ?? STAFF_MESSAGES_HREF), params = useSearchParams(), zone = useZone();
  const archived = live && params?.get("archived") === "1";
  const active = pathname.replace(/\/$/, "") !== STAFF_MESSAGES_HREF;
  const [rows, setRows] = useState(archived ? archivedInitial : initial), [query, setQuery] = useState(""), [dialog, setDialog] = useState<null | "message" | "group">(null);
  // A server refresh (after a read, a new announcement) or moving between /messages and ?archived=1: take the server's rows at once.
  useEffect(() => setRows(archived ? archivedInitial : initial), [archived, archivedInitial, initial]);
  const load = useCallback(async () => {
    const response = await fetch(live ? `/api/messages/conversations${archived ? "?archived=1" : ""}` : "/api/messages", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const body = await response.json() as { conversations?: ConversationRow[]; threads?: InboxRow[] };
    setRows(live ? body.conversations ?? [] : (body.threads ?? []).map(directConversation));
  }, [live, archived]);
  useChatSocket(live ? "inbox" : null, event => { if (event.type === "unread" || event.type === "changed") void load(); });
  usePoll(load);

  const items = useMemo(() => {
    const listed: ThreadListItem[] = rows.map(row => {
      const href = archived ? `${row.href}?archived=1` : row.href;
      return {
        key: row.key, name: row.name, preview: row.preview, time: row.lastAt ? messageTime(row.lastAt, zone) : "", dateTime: row.lastAt, unreadCount: row.unread ? Math.max(1, row.unreadCount) : 0,
        href, current: decoded(row.href) === pathname, archived: row.archived,
        ...(row.kind === "group" ? { icon: "group" as const, iconLabel: "Group" } : {}),
      };
    });
    const announcements: ThreadListItem = {
      key: "announcements", name: "Announcements", preview: latest?.body.replace(/\s+/g, " ") ?? "No announcements yet.", time: latest ? messageTime(latest.createdAt, zone) : "", dateTime: latest?.createdAt ?? "",
      unreadCount: 0, href: ANNOUNCEMENTS_HREF, current: pathname === ANNOUNCEMENTS_HREF, icon: "megaphone", iconLabel: "Announcements",
    };
    return archived ? listed : [announcements, ...listed];
  }, [rows, archived, zone, pathname, latest]);
  const text = query.trim().toLocaleLowerCase(), shown = items.filter(item => matches(item, text));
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
    <Link href={archived ? STAFF_MESSAGES_HREF : `${STAFF_MESSAGES_HREF}?archived=1`} className="staff-inbox__filter">
      <Icon name={archived ? "arrow-left" : "archive"} size={16} />{archived ? "Active conversations" : "Archived groups"}
    </Link>
  ) : undefined;
  const list = (
    <>
      {archived && <p className="staff-inbox__hint">Archived groups are read only.</p>}
      <ThreadList items={shown} label={archived ? "Archived groups" : "Conversations"}
        empty={text ? `No conversation matches “${query.trim()}”.` : archived ? "No archived groups." : "No conversations yet. Start one with New message."}
        link={(item, content, props) => <Link href={item.href} {...props}>{content}</Link>} />
    </>
  );
  return (
    <>
      <TwoPaneLayout list={list} listHeader={listHeader} listFooter={listFooter} active={active} listLabel="Conversations" mainLabel="Conversation"
        back={<Link href={listHref}><Icon name="arrow-left" size={16} />{archived ? "Archived groups" : "All conversations"}</Link>}>
        {children}
      </TwoPaneLayout>
      {dialog === "message" && <NewMessageModal onClose={() => setDialog(null)} />}
      {dialog === "group" && <NewGroupModal onClose={() => setDialog(null)} />}
    </>
  );
}

/** New message: find an active player by name or email and open their thread (nothing is sent until the reply box is used). */
function NewMessageModal({ onClose }: { onClose: () => void }) {
  const router = useRouter(), [query, setQuery] = useState("");
  const { results, searching } = useCandidates(query, undefined, "/api/messages/players");
  return (
    <Modal open onClose={onClose} title="New message" size="lg" description="Find a player by name or email. Their conversation opens; nothing is sent until you write and press Send.">
      <MemberPicker query={query} onQuery={setQuery} results={results} searching={searching} picked={[]} pickLabel="Message" pickIcon="messages"
        onPick={person => { onClose(); router.push(staffThreadHref(person.id)); }} onUnpick={() => undefined} empty="No active player matches." />
    </Modal>
  );
}
