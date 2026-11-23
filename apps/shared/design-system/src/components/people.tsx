"use client";
import { useId } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx, initials } from "./utils";
import type { ChartTone } from "./charts";
import { Progress as ProgressPrimitive } from "./ui/progress";
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from "./ui/avatar";
import { avatarArt, playerAvatarArt } from "./avatar-art";

/** Person shown as an avatar. Without `src`, a `seed` (usually the email) draws a Lorelei avatar; with neither the avatar shows initials on its tone. */
export type Person = { name: string; tone?: ChartTone; src?: string; seed?: string; art?: "player"; online?: boolean };

/**
 * Round avatar: a photo on the shadcn/Radix Avatar (with the initials until it loads or if it fails), else a DiceBear avatar drawn from `seed` (usually the email,
 * drawn locally, see `avatarArt`), else initials. The tone tints the background and keeps text on ink.
 */
export function Avatar({ name, tone = 1, src, seed, art, size = "md", className, decorative = false }: { name: string; tone?: ChartTone; src?: string; seed?: string; art?: Person["art"]; size?: "sm" | "md" | "lg"; className?: string; /** Hidden from screen readers, for an avatar next to the visible name. */ decorative?: boolean }) {
  const classes = cx("ds-avatar", `ds-avatar--${size}`, className);
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": name };
  const artwork = !src && seed?.trim() ? (art === "player" ? playerAvatarArt(seed) : avatarArt(seed)) : undefined;
  // The drawn avatar is a data URI: nothing to wait for, so a plain img renders the same on the server and the client.
  if (artwork) return <span className={cx(classes, "ds-avatar--art")} data-tone={tone} {...a11y}><img className="ds-avatar__image" src={artwork} alt="" /></span>;
  // Without a photo there is nothing to load, so no Radix Avatar is needed: the initials are one span, as before.
  if (!src) return <span className={classes} data-tone={tone} {...a11y}>{initials(name)}</span>;
  return (
    <AvatarRoot className={classes} {...a11y}>
      <AvatarImage className="ds-avatar__image" src={src} alt="" />
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </AvatarRoot>
  );
}

/** Overlapping avatars with a "+N" count for the rest. The accessible name lists everyone. */
export function AvatarGroup({ people, max = 3, size = "sm" }: { people: readonly Person[]; max?: number; size?: "sm" | "md" }) {
  const shown = people.slice(0, max), rest = people.length - shown.length;
  const names = people.map(person => person.name);
  const label = names.length > 2 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(" and ");
  return (
    <span className="ds-avatar-group" role="group" aria-label={people.length ? `Assigned to ${label}` : "Nobody assigned"}>
      {shown.map((person, index) => <Avatar key={`${person.name}-${index}`} name={person.name} tone={person.tone ?? ((index % 4) + 1) as ChartTone} src={person.src} seed={person.seed} art={person.art} size={size} />)}
      {rest > 0 && <span className={cx("ds-avatar", `ds-avatar--${size}`, "ds-avatar--more")} aria-hidden="true">+{rest}</span>}
    </span>
  );
}

/** Profile card: identity, a completion meter and a row of headline figures. */
export function ProfileSummary({ name, role, location, email, avatar, completion, stats, actions }: {
  name: string; role: string; location?: string; email?: string; avatar?: Person; completion?: number;
  stats: readonly { label: string; value: string }[]; actions?: ReactNode;
}) {
  const titleId = useId();
  return (
    <section className="ds-profile" aria-labelledby={titleId}>
      <div className="ds-profile__identity">
        <Avatar name={name} tone={avatar?.tone ?? 1} src={avatar?.src} seed={avatar?.seed ?? email} art={avatar?.art} size="lg" />
        <div>
          <h2 id={titleId}>{name}</h2>
          <p className="ds-profile__meta">
            <span>{role}</span>
            {location && <span><Icon name="map-pin" size={14} />{location}</span>}
            {email && <span><Icon name="mail" size={14} />{email}</span>}
          </p>
        </div>
        {actions && <div className="ds-profile__actions">{actions}</div>}
      </div>
      {completion !== undefined && (
        <div className="ds-profile__completion">
          <span>Profile completion</span>
          <ProgressPrimitive className="ds-meter" aria-label="Profile completion" value={Math.min(100, Math.max(0, completion))} aria-valuenow={completion} indicator={<span />} indicatorStyle={{ width: `${Math.min(100, Math.max(0, completion))}%` }} />
          <b>{completion}%</b>
        </div>
      )}
      <dl className="ds-profile__stats">
        {stats.map(stat => <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}
      </dl>
    </section>
  );
}

/** Right-hand column of notifications, activity and contacts. Collapses under the main column on narrow screens. */
/** Complementary column. Give it a `label` when the page has more than one rail, so each landmark has its own name. */
export function RightRail({ children, label = "Notifications, activity and contacts" }: { children: ReactNode; label?: string }) {
  return <aside className="ds-rail" aria-label={label}>{children}</aside>;
}

export function RailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ds-rail__section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** Unread-style list of notifications. A dot marks unread items; the time follows the text. */
export function NotificationList({ items, empty = "No notifications." }: { items: readonly { id: string; title: string; time: string; unread?: boolean }[]; empty?: string }) {
  if (!items.length) return <p className="ds-rail__empty">{empty}</p>;
  return (
    <ul className="ds-rail__list">
      {items.map(item => (
        <li key={item.id}>
          <span className={cx("ds-rail__dot", item.unread && "is-unread")} aria-hidden="true" />
          <div><p>{item.title}{item.unread && <span className="sr-only"> (unread)</span>}</p><time>{item.time}</time></div>
        </li>
      ))}
    </ul>
  );
}

/** Activity feed: each line names the person who acted, what happened and when. */
export function ActivityList({ items, empty = "No recent activity." }: { items: readonly { id: string; person: Person; text: string; time: string }[]; empty?: string }) {
  if (!items.length) return <p className="ds-rail__empty">{empty}</p>;
  return (
    <ul className="ds-rail__list">
      {items.map(item => (
        <li key={item.id}>
          <Avatar name={item.person.name} tone={item.person.tone} src={item.person.src} seed={item.person.seed} art={item.person.art} size="sm" />
          <div><p>{item.text}</p><time>{item.time}</time></div>
        </li>
      ))}
    </ul>
  );
}

/** Contacts with presence. The dot is paired with the text "Online" or "Offline" for screen readers. */
export function ContactList({ items, onSelect, empty = "No contacts yet." }: { items: readonly Person[]; onSelect?: (person: Person) => void; empty?: string }) {
  if (!items.length) return <p className="ds-rail__empty">{empty}</p>;
  return (
    <ul className="ds-rail__list ds-rail__list--contacts">
      {items.map((person, index) => (
        <li key={person.name}>
          {onSelect
            ? <button type="button" onClick={() => onSelect(person)} className="ds-rail__contact"><ContactBody person={person} index={index} /></button>
            : <span className="ds-rail__contact"><ContactBody person={person} index={index} /></span>}
        </li>
      ))}
    </ul>
  );
}

function ContactBody({ person, index }: { person: Person; index: number }) {
  return (
    <>
      <Avatar name={person.name} tone={person.tone ?? ((index % 4) + 1) as ChartTone} src={person.src} seed={person.seed} art={person.art} size="sm" />
      <span className="ds-rail__name">{person.name}</span>
      {person.online !== undefined && <span className={cx("ds-presence", person.online && "is-online")}><span aria-hidden="true" />{person.online ? "Online" : "Offline"}</span>}
    </>
  );
}

/** Small row with an icon, used for metadata (for example a date or a location). */
export function MetaItem({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <span className="ds-meta"><Icon name={icon} size={14} />{children}</span>;
}
