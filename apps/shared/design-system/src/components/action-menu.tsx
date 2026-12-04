"use client";
import { createContext, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./internal";
import { keepMovedFocus, tabOutOf } from "./focus";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";

export type ActionMenuItem = { label: string; onSelect: () => void; tone?: "danger"; disabled?: boolean; /** Issue #420: a Phosphor icon before the label. */ icon?: IconName };
/** A line between two groups of items. */
export type ActionMenuDivider = { divider: true };
export type ActionMenuEntry = ActionMenuItem | ActionMenuDivider;

/** True inside an open `ActionMenu`: the list's buttons and lines become Radix menu items and separators. */
const InMenu = createContext(false);

/** The card's contents: a button per item and a `role="separator"` line per divider. Dividers are keyed by position, items by label. */
export function ActionMenuList({ items, onSelect }: { items: readonly ActionMenuEntry[]; onSelect: (item: ActionMenuItem) => void }) {
  const inMenu = useContext(InMenu);
  return items.map((entry, index) => {
    if ("divider" in entry) return inMenu
      ? <DropdownMenuSeparator key={`divider-${index}`} className="ds-action-menu__divider" />
      : <div key={`divider-${index}`} className="ds-action-menu__divider" role="separator" />;
    const button = <button key={entry.label} type="button" role="menuitem" className={entry.tone === "danger" ? "is-danger" : undefined} disabled={entry.disabled} onClick={inMenu ? undefined : () => onSelect(entry)}>{entry.icon ? <><Icon name={entry.icon} size={18} className="ds-action-menu__icon" />{entry.label}</> : entry.label}</button>;
    return inMenu ? <DropdownMenuItem key={entry.label} asChild disabled={entry.disabled} onSelect={() => onSelect(entry)}>{button}</DropdownMenuItem> : button;
  });
}

/**
 * Button that opens a floating card of commands, on the shadcn/Radix DropdownMenu. By default it is a "···" button for table rows;
 * pass `children` for a custom trigger (for example a user chip) and `placement="start"` to align the card to its left edge.
 * `items` may hold `{ divider: true }` entries to separate groups; the keys move across the items only. A tall card scrolls inside the window.
 */
export function ActionMenu({ label, items, className, children, placement = "end" }: { label: string; items: readonly ActionMenuEntry[]; className?: string; children?: ReactNode; placement?: "start" | "end" }) {
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const [wrap, setWrap] = useState<HTMLSpanElement | null>(null), [open, setOpen] = useState(false);
  return (
    <span className="ds-action-menu-wrap" ref={setWrap}>
      {/* Not modal: like before, the page stays usable and a dialog opened from an item is not blocked. */}
      <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button ref={trigger} type="button" className={cx(!children && "ds-action-trigger", className)} aria-label={label}>
            {children ?? <Icon name="more" size={20} weight="bold" />}
          </button>
        </DropdownMenuTrigger>
        {/* The card renders inside the wrapper, next to its trigger (in the table row), as before; Radix still places it. */}
        <DropdownMenuContent ref={menu} container={wrap} className={cx("ds-action-menu", placement === "start" && "ds-action-menu--start")} aria-label={label} side="bottom" align={placement} sideOffset={6} collisionPadding={12}
          onKeyDown={event => { if (tabOutOf(event, menu.current, trigger.current, { anywhere: true })) setOpen(false); }}
          onCloseAutoFocus={event => keepMovedFocus(event, menu.current)}>
          <InMenu.Provider value={true}>
            {/* Focus goes back to the trigger before the item runs, so a dialog it opens returns focus there. The item still runs inside the click, so clipboard writes keep their user gesture. */}
            <ActionMenuList items={items} onSelect={item => { trigger.current?.focus(); item.onSelect(); }} />
          </InMenu.Provider>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
