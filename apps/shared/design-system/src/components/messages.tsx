import type { FormEvent, ReactNode } from "react";
import { Button } from "./button";
import { TextareaField } from "./field";
import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * Messaging (portal issue #266): direct messages between a player and the FXP team, and one-way announcements. Mobile first; works in the player shell and the staff shell.
 * - `MessageThread`: the conversation, oldest first. "mine" bubbles sit on the right, the other side's on the left with the sender's name.
 * - `MessageComposer`: a textarea with a character counter and a Send button; Enter with Ctrl or Cmd sends.
 * - `AnnouncementCard`: a read-only announcement, marked "Announcement", with an unread dot. No reply.
 * - `InboxList`: the team's list of threads (name, preview, time), unread ones marked.
 */
export type ThreadItem = { id: string; mine: boolean; sender: string; body: string; time: string; dateTime: string };

export function MessageThread({ items, empty = "No messages yet.", label = "Messages", className }: { items: readonly ThreadItem[]; empty?: ReactNode; label?: string; className?: string }) {
  if (!items.length) return <p className={cx("ds-message-thread__empty", className)}>{empty}</p>;
  return (
    <ol className={cx("ds-message-thread", className)} aria-label={label}>
      {items.map(item => (
        <li key={item.id} className="ds-message" data-side={item.mine ? "mine" : "theirs"}>
          <p className="ds-message__meta"><span className="ds-message__sender">{item.sender}</span> <time dateTime={item.dateTime}>{item.time}</time></p>
          <p className="ds-message__body">{item.body}</p>
        </li>
      ))}
    </ol>
  );
}

export function MessageComposer({ value, onChange, onSend, maxLength = 2000, sending = false, disabled = false, error, label = "Message", placeholder = "Write a message", sendLabel = "Send", className }: {
  value: string; onChange: (value: string) => void; onSend: () => void; maxLength?: number; sending?: boolean; disabled?: boolean; error?: ReactNode; label?: string; placeholder?: string; sendLabel?: string; className?: string;
}) {
  const blank = !value.trim();
  function submit(event: FormEvent) { event.preventDefault(); if (!blank && !sending && !disabled) onSend(); }
  return (
    <form className={cx("ds-message-composer", className)} onSubmit={submit}>
      <TextareaField bare aria-label={label} placeholder={placeholder} value={value} maxLength={maxLength} rows={3} disabled={disabled} invalid={!!error}
        onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(event); }} />
      {error && <p className="ds-message-composer__error" role="alert">{error}</p>}
      <div className="ds-message-composer__actions">
        <Button type="submit" icon="paper-plane" loading={sending} disabled={blank || disabled}>{sendLabel}</Button>
      </div>
    </form>
  );
}

export function AnnouncementCard({ body, time, dateTime, unread = false, label = "Announcement", from, className }: { body: string; time: string; dateTime: string; unread?: boolean; label?: string; /** A line under the label, for example the group it went to. */ from?: ReactNode; className?: string }) {
  return (
    <article className={cx("ds-announcement", className)} data-unread={unread || undefined}>
      <header className="ds-announcement__head">
        <Icon name="megaphone" size={20} />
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
