import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { DisclosureCard } from "./progress-disclosure";
import { cx } from "./utils";

/** One person or team the player can message. `href` is the message link (a WhatsApp link, say); without it the row shows no button. */
export type PlayerContact = {
  key: string;
  /** Who this is to the player, such as "Your closer". */
  role: string;
  name: string;
  /** A photo or drawn avatar (`Avatar`); without it the `icon` shows in a tile. */
  avatar?: ReactNode;
  icon?: IconName;
  /** A short line under the name, such as the reply time. */
  note?: string;
  href?: string | null;
  /** The button text, such as "WhatsApp". */
  actionLabel: string;
  /** The button icon. Defaults to `"whatsapp"`. */
  actionIcon?: IconName;
  /** Called when the button is pressed (the link still opens), for a tap log. */
  onAction?: () => void;
};

/**
 * The player's contacts card (issue #181): one row per contact, each with an avatar or icon tile, the name, the role, an optional note and a message button that opens in a new tab.
 * Issue #220: it folds like the progress stepper (`DisclosureCard`, the `ProgressStepsDisclosure` markup): a compact header row, closed by default
 * (`defaultOpen` changes that), previewing who is in it; it sits in the page flow and scrolls with the page.
 * Part of the player shell (`PlayerShell` `contacts`), so it shows on every player screen. No rows: nothing is rendered.
 */
export function PlayerContactsCard({ contacts, title = "Your contacts", defaultOpen = false, className }: { contacts: readonly PlayerContact[]; title?: string; defaultOpen?: boolean; className?: string }) {
  if (!contacts.length) return null;
  const summary = (
    <>
      <span className="ds-progress-disclosure__title">{title}</span>
      <span className="ds-progress-disclosure__count"><span aria-hidden="true"> · </span>{contacts.map(contact => contact.name).join(", ")}</span>
    </>
  );
  return (
    <DisclosureCard label={title} summary={summary} defaultOpen={defaultOpen} className={cx("ds-contacts-card", className)}>
      <ul className="ds-contacts-card__list" role="list">
        {contacts.map(contact => (
          <li key={contact.key} className="ds-contacts-card__row">
            {contact.avatar ?? <span className="ds-contacts-card__tile" aria-hidden="true"><Icon name={contact.icon ?? "user"} size={22} /></span>}
            <span className="ds-contacts-card__text">
              <span className="ds-contacts-card__role">{contact.role}</span>
              <strong className="ds-contacts-card__name">{contact.name}</strong>
              {contact.note && <span className="ds-contacts-card__note">{contact.note}</span>}
            </span>
            {contact.href && (
              <a className="ds-contacts-card__action" href={contact.href} target="_blank" rel="noopener noreferrer" aria-label={`${contact.actionLabel}: ${contact.name}`} onClick={contact.onAction}>
                <Icon name={contact.actionIcon ?? "whatsapp"} size={20} weight="fill" /><span>{contact.actionLabel}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </DisclosureCard>
  );
}
