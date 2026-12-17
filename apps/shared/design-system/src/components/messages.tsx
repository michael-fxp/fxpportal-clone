import type { ReactNode, Ref } from "react";
import { Button } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Avatar } from "./people";
import { Skeleton } from "./skeleton";
import { StatusBadge } from "./status-badge";
import type { StatusTone } from "./status-badge";
import { cx } from "./utils";
export { MessageComposer } from "./message-composer";

/**
 * Messaging (portal issue #266): direct messages between a player and the FXP team, and one-way announcements. Mobile first; works in the player shell and the staff shell.
 * - `MessageThread`: the conversation, oldest first. "mine" bubbles sit on the right, the other side's on the left with the sender's name.
 * - `MessageComposer`: a textarea with a character counter and a Send button; Enter with Ctrl or Cmd sends.
 * - `AnnouncementCard`: a read-only announcement, marked "Announcement", with an unread dot. No reply.
 * - `InboxList`: the team's list of threads (name, preview, time), unread ones marked.
 * Issue #375 (group chats): a thread item may be a tombstone (`deleted`: "Message deleted", no text), carry the gold team badge (`team`) and a Delete button (`canDelete` with
 * `onDelete`). `ConversationList` is the one mixed list of 1:1 threads and groups, each with its Phosphor icon; `MemberPicker` searches and picks players for a group;
 * `GroupMemberList` lists a group's members with mute and remove actions.
 * Issue #420 (the staff chat pane): `ChatPane`, `ChatHeader`, `DateDivider`, `ReadReceipt` and `MessageThread`'s `chat` variant (bubbles, day lines, read receipts).
 * Issue #419 (the two-pane staff inbox): `TwoPaneLayout` puts the list beside the open conversation (one third and two thirds from 1024 px; one pane at a time below, with
 * a back link), and `ThreadList` is the list with an avatar, the name, the newest message, its time and an unread count per row.
 * Issue #563 (the player's Messages redesign, dark and gold): the `player` variants of `ConversationList`, `MessageThread` and `MessageComposer`, the compact
 * `AnnouncementCard`, `VerifiedSeal`, `ConversationTitle` and `MessageBox` (the thread's own scrolling box). The staff `default` and `chat` variants do not change.
 */
/** Issue #604: a small pill by a sender's name (for the team: "Player" or "Guardian"), a `StatusBadge`. */
export type SenderBadge = { label: string; tone?: StatusTone };
export type ThreadItem = { id: string; mine: boolean; sender: string; body: string; time: string; dateTime: string; /** A deleted message: the row stays, the text is gone. */ deleted?: boolean;
  /** The FXP team's message as a player sees it: a gold team badge by the sender. */ team?: boolean; /** Shows Delete (with `onDelete` on the thread). */ canDelete?: boolean;
  /** Issue #420, `variant="chat"` only: show the sender's name over the bubble (else it is read to screen readers only). */ showSender?: boolean;
  /** Issue #604, `variant="chat"` only: a badge after the sender's name (shown with `showSender`). */ badge?: SenderBadge;
  /** Issue #438, `variant="chat"` only: a small line under the bubble, such as "Sent from: payment screen". */ note?: string;
  /** Issue #420, `variant="chat"` and issue #563, `variant="player"`: "Sent" or "Seen <time>" under the message. */ receipt?: ReadReceiptState };
/** Issue #420: a day line between messages ("Today", "Yesterday", "Dec 1, 2026"). */
export type ThreadDivider = { divider: string; key: string; dateTime?: string };
export type ThreadEntry = ThreadItem | ThreadDivider;
const isDivider = (entry: ThreadEntry): entry is ThreadDivider => "divider" in entry;

/**
 * The conversation, oldest first. `variant="default"`: every message with its sender and time over a bordered card, mine on the right.
 * Issue #563, `variant="player"` (the player's dark-and-gold screens): the sender and the time over each bubble, the other side's on the left in a dark surface with a subtle
 * border, mine on the right in a raised surface with a gold border; day lines between days; the read receipt and Delete under the bubble.
 * Issue #420, `variant="chat"` (the team's chat pane): bubbles, the other side's on the left in the subtle surface with a small avatar, mine on the right in the inverse
 * colours; the sender's name only where `showSender`; the time and the read receipt under the bubble; day lines between days.
 */
export function MessageThread({ items, empty = "No messages yet.", label = "Messages", deletedLabel = "Message deleted", onDelete, variant = "default", className }: {
  items: readonly ThreadEntry[]; empty?: ReactNode; label?: string; deletedLabel?: string; /** Called with the message id when its Delete button is pressed. */ onDelete?: (id: string) => void;
  variant?: "default" | "chat" | "player"; className?: string;
}) {
  if (!items.some(entry => !isDivider(entry))) return <p className={cx("ds-message-thread__empty", variant === "player" && "ds-message-thread__empty--player", className)}>{empty}</p>;
  const remove = (item: ThreadItem) => onDelete && item.canDelete && !item.deleted
    ? <button type="button" className="ds-message__delete" onClick={() => onDelete(item.id)} aria-label={`Delete message from ${item.time}`}><Icon name="trash" size={14} /> Delete</button> : null;
  if (variant === "chat") return (
    <ol className={cx("ds-message-thread ds-message-thread--chat", className)} aria-label={label}>
      {items.map(entry => isDivider(entry)
        ? <li key={`divider-${entry.key}`} className="ds-message-thread__divider"><DateDivider label={entry.divider} dateTime={entry.dateTime} /></li>
        : (
          <li key={entry.id} className="ds-message ds-message--chat" data-side={entry.mine ? "mine" : "theirs"} data-deleted={entry.deleted || undefined}>
            {entry.showSender
              ? <p className="ds-message__from">{entry.sender}{entry.team && <> <span className="ds-message__team">Team</span></>}{entry.badge && <StatusBadge tone={entry.badge.tone}>{entry.badge.label}</StatusBadge>}</p>
              : <span className="sr-only">{entry.sender}: </span>}
            <div className="ds-message__row">
              {!entry.mine && <Avatar name={entry.sender} tone={toneOf(entry.sender)} size="sm" decorative className="ds-message__avatar" />}
              {entry.deleted ? <p className="ds-message__bubble ds-message__bubble--deleted">{deletedLabel}</p> : <p className="ds-message__bubble">{entry.body}</p>}
            </div>
            <p className="ds-message__meta"><time dateTime={entry.dateTime}>{entry.time}</time>{entry.receipt && <ReadReceipt {...entry.receipt} />}{remove(entry)}</p>
            {entry.note && <p className="ds-message__note">{entry.note}</p>}
          </li>
        ))}
    </ol>
  );
  if (variant === "player") return (
    <ol className={cx("ds-message-thread ds-message-thread--player", className)} aria-label={label}>
      {items.map(entry => isDivider(entry)
        ? <li key={`divider-${entry.key}`} className="ds-message-thread__divider"><DateDivider label={entry.divider} dateTime={entry.dateTime} /></li>
        : (
          <li key={entry.id} className="ds-message ds-message--player" data-side={entry.mine ? "mine" : "theirs"} data-deleted={entry.deleted || undefined}>
            <p className="ds-message__meta"><span className="ds-message__sender">{entry.sender}</span><time dateTime={entry.dateTime}>{entry.time}</time></p>
            {entry.deleted ? <p className="ds-message__bubble ds-message__bubble--deleted">{deletedLabel}</p> : <p className="ds-message__bubble">{entry.body}</p>}
            {(entry.receipt || remove(entry)) && <p className="ds-message__foot">{entry.receipt && <ReadReceipt {...entry.receipt} />}{remove(entry)}</p>}
          </li>
        ))}
    </ol>
  );
  return (
    <ol className={cx("ds-message-thread", className)} aria-label={label}>
      {items.map(item => isDivider(item)
        ? <li key={`divider-${item.key}`} className="ds-message-thread__divider"><DateDivider label={item.divider} dateTime={item.dateTime} /></li>
        : (
        <li key={item.id} className="ds-message" data-side={item.mine ? "mine" : "theirs"} data-deleted={item.deleted || undefined}>
          <p className="ds-message__meta"><span className="ds-message__sender">{item.sender}</span>{item.team && <> <span className="ds-message__team">Team</span></>} <time dateTime={item.dateTime}>{item.time}</time>
            {onDelete && item.canDelete && !item.deleted && <> {remove(item)}</>}</p>
          {item.deleted ? <p className="ds-message__body ds-message__body--deleted">{deletedLabel}</p> : <p className="ds-message__body">{item.body}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Issue #420: a day line in a thread: a rule each side of the label ("Today", "Yesterday", "Dec 1, 2026"). */
export function DateDivider({ label, dateTime, className }: { label: ReactNode; /** The day, for example "2026-12-01". */ dateTime?: string; className?: string }) {
  return (
    <div className={cx("ds-date-divider", className)}>
      <span className="ds-date-divider__label">{dateTime ? <time dateTime={dateTime}>{label}</time> : label}</span>
    </div>
  );
}

export type ReadReceiptState = { seen: boolean; /** When it was seen, as shown ("11:45 AM"). */ time?: string; dateTime?: string };
/** Issue #420: under the newest message to the player: "Sent" (one tick) until they read it, then "Seen <time>" (two ticks). */
export function ReadReceipt({ seen, time, dateTime, className }: ReadReceiptState & { className?: string }) {
  return (
    <span className={cx("ds-read-receipt", className)} data-seen={seen || undefined}>
      <Icon name={seen ? "checks" : "check"} size={14} />
      {seen ? <>Seen{time && <> {dateTime ? <time dateTime={dateTime}>{time}</time> : time}</>}</> : "Sent"}
    </span>
  );
}

/**
 * Issue #420: the top of an open conversation: an avatar with the initials (or an icon, for a group), the name as the page heading, a line under it (for example the
 * position and country, or the member count) and the actions on the right (for example an `ActionMenu`).
 */
export function ChatHeader({ name, meta, icon, iconLabel, actions, className }: {
  name: string; meta?: ReactNode; /** An icon in place of the initials, with its label for screen readers. */ icon?: IconName; iconLabel?: string; actions?: ReactNode; className?: string;
}) {
  return (
    <header className={cx("ds-chat-header", className)}>
      {icon
        ? <span className="ds-chat-header__icon"><Icon name={icon} size={20} aria-label={iconLabel} /></span>
        : <Avatar name={name} tone={toneOf(name)} size="md" decorative className="ds-chat-header__avatar" />}
      <div className="ds-chat-header__text">
        <h1 className="ds-chat-header__name">{name}</h1>
        {meta && <p className="ds-chat-header__meta">{meta}</p>}
      </div>
      {actions && <div className="ds-chat-header__actions">{actions}</div>}
    </header>
  );
}

/**
 * Issue #420: an open conversation filling the two-pane layout's conversation pane: the header on top, the thread scrolling in the middle and the `footer` (the composer, or
 * a notice) pinned at the bottom. The scrolling part takes keyboard focus, so it scrolls with the arrow keys too.
 */
export function ChatPane({ header, children, footer, label = "Messages", className }: { header: ReactNode; children: ReactNode; footer?: ReactNode; /** The scrolling part's name. */ label?: string; className?: string }) {
  return (
    <div className={cx("ds-chat-pane", className)}>
      {header}
      <div className="ds-chat-pane__body" role="region" aria-label={label} tabIndex={0}>{children}</div>
      {footer && <div className="ds-chat-pane__footer">{footer}</div>}
    </div>
  );
}

/** Issue #563: `compact` (the player's Messages list): a tighter card with a smaller icon, for the read-only Announcements section above the conversations. */
export function AnnouncementCard({ body, time, dateTime, unread = false, label = "Announcement", from, compact = false, className }: { body: string; time: string; dateTime: string; unread?: boolean; label?: string; /** A line under the label, for example the group it went to. */ from?: ReactNode; compact?: boolean; className?: string }) {
  return (
    <article className={cx("ds-announcement", compact && "ds-announcement--compact", className)} data-unread={unread || undefined}>
      <header className="ds-announcement__head">
        <Icon name="megaphone" size={compact ? 16 : 20} />
        <span className="ds-announcement__label">{label}</span>
        {unread && <span className="ds-announcement__dot"><span className="sr-only">Unread</span></span>}
        <time className="ds-announcement__time" dateTime={dateTime}>{time}</time>
      </header>
      {from && <p className="ds-announcement__from">{from}</p>}
      <p className="ds-announcement__body">{body}</p>
    </article>
  );
}

export type InboxItem = { key: string; name: string; preview: string; time: string; dateTime: string; unread: boolean; href: string; current?: boolean };
export function InboxList({ items, link, empty = "No conversations yet.", label = "Conversations", className }: {
  items: readonly InboxItem[]; link?: (item: InboxItem, content: ReactNode, props: { className: string; "aria-current"?: "page" }) => ReactNode; empty?: ReactNode; label?: string; className?: string;
}) {
  if (!items.length) return <p className={cx("ds-inbox__empty", className)}>{empty}</p>;
  return (
    <ul className={cx("ds-inbox", className)} aria-label={label}>
      {items.map(item => {
        const content = (
          <>
            <span className="ds-inbox__top">
              <span className="ds-inbox__name">{item.name}</span>
              {item.unread && <span className="ds-inbox__dot"><span className="sr-only">Unread</span></span>}
              <time className="ds-inbox__time" dateTime={item.dateTime}>{item.time}</time>
            </span>
            <span className="ds-inbox__preview">{item.preview}</span>
          </>
        );
        const props = { className: "ds-inbox__link", "aria-current": item.current ? "page" as const : undefined };
        return <li key={item.key} data-unread={item.unread || undefined}>{link ? link(item, content, props) : <a href={item.href} {...props}>{content}</a>}</li>;
      })}
    </ul>
  );
}

/* ---------- Issue #563: the player's Messages pieces ---------- */

/** The gold seal by the FUTXPERFORM Team (a Phosphor `seal-check`), read as "Verified". */
export function VerifiedSeal({ label = "Verified", size = 16, className }: { label?: string; size?: number; className?: string }) {
  return <span className={cx("ds-verified-seal", className)} role="img" aria-label={label}><Icon name="seal-check" size={size} weight="fill" /></span>;
}

/** The open conversation's title on the player's screens: the name in capitals, with the `VerifiedSeal` when `verified` (the team thread), and an optional line under it. */
export function ConversationTitle({ name, verified = false, meta, className }: { name: string; verified?: boolean; meta?: ReactNode; className?: string }) {
  return (
    <header className={cx("ds-conversation-title", className)}>
      <h1 className="ds-conversation-title__name"><span className="ds-conversation-title__text">{name}</span>{verified && <VerifiedSeal size={18} />}</h1>
      {meta && <p className="ds-conversation-title__meta">{meta}</p>}
    </header>
  );
}

/**
 * The thread's own box on the player's screens: bordered, a fixed height, and it scrolls by itself (the page does not). It takes keyboard focus, so it scrolls with the arrow
 * keys too. `ref` reaches the scrolling element, so the page can keep the newest message in view.
 */
export function MessageBox({ children, label = "Messages", ref, className }: { children: ReactNode; label?: string; ref?: Ref<HTMLDivElement>; className?: string }) {
  return <div ref={ref} className={cx("ds-message-box", className)} role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

/* ---------- Issue #375: the mixed conversation list, the member picker and the member list ---------- */

export type ConversationItem = {
  key: string; kind: "direct" | "group"; name: string; preview: string; time: string; dateTime: string; unread: boolean; href: string;
  /** A short line after the name, for example "12 members" or "Archived". */ meta?: string; archived?: boolean; current?: boolean;
};
/**
 * 1:1 threads and groups in one list (the caller sorts: unread first, then newest). A Phosphor icon says which is which; the icon's label is read by screen readers.
 * Issue #563, `variant="player"`: no icon and no card per row; hairlines above, below and between the rows; the name (with the gold `VerifiedSeal` on the 1:1 thread with the
 * team, never on a group) and a gold dot when unread, the time in mono on the right, and the preview on one line, brighter while unread.
 */
export function ConversationList({ items, link, empty = "No conversations yet.", label = "Conversations", variant = "default", className }: {
  items: readonly ConversationItem[]; link?: (item: ConversationItem, content: ReactNode, props: { className: string; "aria-current"?: "page" }) => ReactNode; empty?: ReactNode; label?: string;
  variant?: "default" | "player"; className?: string;
}) {
  if (!items.length) return <p className={cx("ds-inbox__empty", className)}>{empty}</p>;
  const player = variant === "player";
  return (
    <ul className={cx("ds-inbox ds-conversations", player && "ds-conversations--player", className)} aria-label={label}>
      {items.map(item => {
        const content = player ? (
          <>
            <span className="ds-inbox__top">
              <span className="ds-inbox__name">{item.name}</span>
              {item.kind === "direct" && <VerifiedSeal />}
              {item.unread && <span className="ds-inbox__dot"><span className="sr-only">Unread</span></span>}
              <time className="ds-inbox__time" dateTime={item.dateTime}>{item.time}</time>
            </span>
            <span className="ds-inbox__preview">{item.preview}</span>
          </>
        ) : (
          <>
            <span className="ds-conversations__icon" data-kind={item.kind}><Icon name={item.kind === "group" ? "group" : "messages"} size={20} aria-label={item.kind === "group" ? "Group" : "Direct message"} /></span>
            <span className="ds-conversations__text">
              <span className="ds-inbox__top">
                <span className="ds-inbox__name">{item.name}</span>
                {item.meta && <span className="ds-conversations__meta">{item.meta}</span>}
                {item.unread && <span className="ds-inbox__dot"><span className="sr-only">Unread</span></span>}
                <time className="ds-inbox__time" dateTime={item.dateTime}>{item.time}</time>
              </span>
              <span className="ds-inbox__preview">{item.preview}</span>
            </span>
          </>
        );
        const props = { className: player ? "ds-inbox__link" : "ds-inbox__link ds-conversations__link", "aria-current": item.current ? "page" as const : undefined };
        return <li key={item.key} data-unread={item.unread || undefined} data-kind={item.kind} data-archived={item.archived || undefined}>{link ? link(item, content, props) : <a href={item.href} {...props}>{content}</a>}</li>;
      })}
    </ul>
  );
}

export type PickerPerson = { id: string; name: string; /** A second line, for example an email or "Already in the group". */ detail?: string; disabled?: boolean };
/**
 * Search for players and pick them (issue #375: add members to a group). Controlled: the caller runs the search and keeps the picked list. Picked people show as removable chips
 * above the results; a result already picked or `disabled` has no Add button. `max` caps the picked list.
 */
export function MemberPicker({ query, onQuery, results, picked, onPick, onUnpick, searching = false, max, label = "Search players", placeholder = "Name or email", empty = "No player matches.", pickLabel = "Add", pickIcon = "user-plus", maxLength, className }: {
  query: string; onQuery: (value: string) => void; results: readonly PickerPerson[]; picked: readonly PickerPerson[]; onPick: (person: PickerPerson) => void; onUnpick: (id: string) => void;
  searching?: boolean; max?: number; label?: string; placeholder?: string; empty?: ReactNode;
  /** Issue #419: the result button's text and icon ("Message" to open a thread with one player). */ pickLabel?: string; pickIcon?: IconName; /** The most characters the search box takes. */ maxLength?: number; className?: string;
}) {
  const full = max !== undefined && picked.length >= max, chosen = new Set(picked.map(person => person.id));
  return (
    <div className={cx("ds-member-picker", className)}>
      {picked.length > 0 && (
        <ul className="ds-member-picker__picked" aria-label="Picked players">
          {picked.map(person => (
            <li key={person.id} className="ds-member-picker__chip">
              <span>{person.name}</span>
              <button type="button" className="ds-member-picker__unpick" onClick={() => onUnpick(person.id)} aria-label={`Remove ${person.name}`}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <label className="ds-member-picker__search">
        <span className="sr-only">{label}</span>
        <Icon name="search" size={18} />
        <input type="search" value={query} placeholder={placeholder} aria-label={label} maxLength={maxLength} autoComplete="off" onChange={event => onQuery(event.target.value)} />
      </label>
      {query.trim() && (searching
        ? <p className="ds-member-picker__status" role="status">Searching…</p>
        : results.length
          ? <ul className="ds-member-picker__results" aria-label="Matching players">
              {results.map(person => (
                <li key={person.id} className="ds-member-picker__result">
                  <span className="ds-member-picker__who"><span className="ds-member-picker__name">{person.name}</span>{person.detail && <span className="ds-member-picker__detail">{person.detail}</span>}</span>
                  {chosen.has(person.id) ? <span className="ds-member-picker__added">Picked</span>
                    : !person.disabled && <Button type="button" size="small" variant="secondary" icon={pickIcon} disabled={full} onClick={() => onPick(person)}>{pickLabel}</Button>}
                </li>
              ))}
            </ul>
          : <p className="ds-member-picker__status" role="status">{empty}</p>)}
      {full && <p className="ds-member-picker__status">The group is full ({max} players).</p>}
    </div>
  );
}

export type GroupMember = { id: string; name: string; detail?: string; muted: boolean };
/** A group's members with Mute or Unmute and Remove (each shown only when its handler is given). A muted member reads but cannot post. */
export function GroupMemberList({ members, onMute, onRemove, busy, empty = "No players in this group yet.", label = "Members", className }: {
  members: readonly GroupMember[]; onMute?: (member: GroupMember, muted: boolean) => void; onRemove?: (member: GroupMember) => void; /** The member id whose action is running. */ busy?: string;
  empty?: ReactNode; label?: string; className?: string;
}) {
  if (!members.length) return <p className={cx("ds-inbox__empty", className)}>{empty}</p>;
  return (
    <ul className={cx("ds-group-members", className)} aria-label={label}>
      {members.map(member => (
        <li key={member.id} className="ds-group-members__row" data-muted={member.muted || undefined}>
          <span className="ds-member-picker__who">
            <span className="ds-member-picker__name">{member.name}{member.muted && <span className="ds-group-members__muted"> · Muted</span>}</span>
            {member.detail && <span className="ds-member-picker__detail">{member.detail}</span>}
          </span>
          <span className="ds-group-members__actions">
            {onMute && <Button type="button" size="small" variant="secondary" icon={member.muted ? "unmute" : "mute"} disabled={busy === member.id} onClick={() => onMute(member, !member.muted)}>{member.muted ? "Unmute" : "Mute"}</Button>}
            {onRemove && <Button type="button" size="small" variant="secondary" icon="user-minus" disabled={busy === member.id} onClick={() => onRemove(member)}>Remove</Button>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------- Issue #419: the two-pane staff inbox ---------- */

/**
 * The list beside the open conversation inside one unified bordered container. From 1024 px wide: the list takes one third and the conversation two thirds, split by a
 * single 1 px vertical hairline divider. Below: one pane at a time; the list while nothing is `active`, else the conversation with the `back` link above it (hidden from
 * 1024 px, where the list is in view). Pass `listHeader` / `listFooter` to pin compact chrome above / below a scrolling list.
 */
export function TwoPaneLayout({ list, listHeader, listFooter, children, active, back, listLabel = "Conversations", mainLabel = "Conversation", className }: {
  list: ReactNode; /** Pinned top bar inside the list pane (for example search and New message), separated by a 1 px bottom divider. */ listHeader?: ReactNode;
  /** Pinned bottom bar inside the list pane (for example an Archived groups link), separated by a 1 px top divider. */ listFooter?: ReactNode;
  children: ReactNode; /** A conversation is open (below 1024 px it replaces the list). */ active: boolean; /** The way back to the list below 1024 px, for example a link. */ back?: ReactNode;
  listLabel?: string; mainLabel?: string; className?: string;
}) {
  const framedList = listHeader !== undefined || listFooter !== undefined;
  return (
    <div className={cx("ds-two-pane", className)} data-active={active || undefined}>
      <aside className="ds-two-pane__list" aria-label={listLabel}>
        {framedList ? (
          <>
            {listHeader && <div className="ds-two-pane__header">{listHeader}</div>}
            <div className="ds-two-pane__scroll">{list}</div>
            {listFooter && <div className="ds-two-pane__footer">{listFooter}</div>}
          </>
        ) : list}
      </aside>
      <section className="ds-two-pane__main" aria-label={mainLabel}>
        {back && <div className="ds-two-pane__back">{back}</div>}
        {children}
      </section>
    </div>
  );
}

/** The empty conversation pane: an icon, a title and a line, centred. */
export function TwoPaneEmpty({ title, children, icon = "messages", className }: { title: ReactNode; children?: ReactNode; icon?: IconName; className?: string }) {
  return (
    <div className={cx("ds-two-pane__empty", className)}>
      <span className="ds-two-pane__empty-icon"><Icon name={icon} size={28} /></span>
      <p className="ds-two-pane__empty-title">{title}</p>
      {children && <p className="ds-two-pane__empty-text">{children}</p>}
    </div>
  );
}

export type ThreadListItem = {
  key: string; name: string; preview: string; time: string; dateTime: string; href: string;
  /** Unread messages; 0 shows no count. Above 99 shows "99+". */ unreadCount: number;
  /** An icon in place of the initials (for example a group or announcements), with its label for screen readers. */ icon?: IconName; iconLabel?: string;
  /** A short line after the name, for example "12 players" or "Archived". */ meta?: string; archived?: boolean; current?: boolean;
  /** Issue #604: a badge after the name, for example who wrote the newest message ("Player" or "Guardian"). */ badge?: SenderBadge;
};
const countText = (count: number) => (count > 99 ? "99+" : String(count));
/** Picks one of the four avatar tones from the name, so a person keeps their colour. */
const toneOf = (name: string) => ((Array.from(name).reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) % 9973, 7) % 4) + 1) as 1 | 2 | 3 | 4;

/** The conversation list of the two-pane inbox: avatar (initials, or an icon), name, newest message, time and unread count. The open row is marked `aria-current="page"`. */
export function ThreadList({ items, link, empty = "No conversations yet.", label = "Conversations", className }: {
  items: readonly ThreadListItem[]; link?: (item: ThreadListItem, content: ReactNode, props: { className: string; "aria-current"?: "page" }) => ReactNode; empty?: ReactNode; label?: string; className?: string;
}) {
  if (!items.length) return <p className={cx("ds-thread-list__empty", className)}>{empty}</p>;
  return (
    <ul className={cx("ds-thread-list", className)} aria-label={label}>
      {items.map(item => {
        const content = (
          <>
            {item.icon
              ? <span className="ds-thread-list__icon"><Icon name={item.icon} size={18} aria-label={item.iconLabel} /></span>
              : <Avatar name={item.name} tone={toneOf(item.name)} size="md" decorative className="ds-thread-list__avatar" />}
            <span className="ds-thread-list__text">
              <span className="ds-thread-list__top">
                <span className="ds-thread-list__name">{item.name}</span>
                {item.badge && <StatusBadge tone={item.badge.tone}>{item.badge.label}</StatusBadge>}
                {item.meta && <span className="ds-thread-list__meta">{item.meta}</span>}
                <time className="ds-thread-list__time" dateTime={item.dateTime}>{item.time}</time>
              </span>
              <span className="ds-thread-list__bottom">
                <span className="ds-thread-list__preview">{item.preview}</span>
                {item.unreadCount > 0 && <span className="ds-thread-list__count">{countText(item.unreadCount)}<span className="sr-only"> unread</span></span>}
              </span>
            </span>
          </>
        );
        const props = { className: "ds-thread-list__link", "aria-current": item.current ? "page" as const : undefined };
        return <li key={item.key} data-unread={item.unreadCount > 0 || undefined} data-archived={item.archived || undefined}>{link ? link(item, content, props) : <a href={item.href} {...props}>{content}</a>}</li>;
      })}
    </ul>
  );
}

/**
 * Issue #540 (PRD #535, decision 4): the placeholder of a `ThreadList` while its conversations stream in: rows as tall as the real ones (a round avatar, the name line and
 * the preview line), so the list does not move when they arrive. Announced once as `label`.
 */
export function ThreadListSkeleton({ rows = 8, label = "Loading conversations", className }: { rows?: number; label?: string; className?: string }) {
  return (
    <div className={cx("ds-thread-list ds-thread-list--skeleton", className)} role="status" aria-live="polite">
      <span className="ds-skeleton-label">{label}</span>
      {Array.from({ length: Math.min(50, Math.max(1, Math.floor(rows))) }, (_, row) => (
        <div key={row} className="ds-thread-list__link ds-thread-list__skeleton-row" aria-hidden="true">
          <Skeleton variant="circle" size={36} />
          <span className="ds-thread-list__text"><Skeleton variant="line" width="45%" /><Skeleton variant="line" width="80%" /></span>
        </div>
      ))}
    </div>
  );
}
