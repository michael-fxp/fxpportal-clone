import type { AnchorHTMLAttributes, ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { cx } from "./internal";
import { ActionMenu, type ActionMenuEntry } from "./action-menu";

export type ButtonGroupSize = "md" | "sm";
export type ButtonGroupVariant = "default" | "solid";

export type ButtonGroupProps = Omit<HTMLAttributes<HTMLDivElement>, "role"> & {
  /** Names the group for screen readers (`aria-label`). */
  label: string;
  /** `md` is 40px tall, `sm` 32px (for compact tool clusters such as zoom). */
  size?: ButtonGroupSize;
  /** `default` is the outlined surface, `solid` the filled ink surface for a primary row. */
  variant?: ButtonGroupVariant;
  /** Extra actions behind a trailing chevron segment, in the DS `ActionMenu` (a Radix menu). */
  menu?: { label?: string; items: readonly ActionMenuEntry[] };
  /** On phones (560px and narrower) stack the segments full width, one per row, with horizontal dividers: for a row too long for a phone. */
  stack?: boolean;
  children: ReactNode;
};

/**
 * Related actions on one object joined in one rounded box, with thin inset dividers between the segments (plan 0105). Each segment runs its own action
 * and none stays selected: use `SegmentedControl` to choose an option, `ActionGroup` for separate buttons, and keep a modal's Cancel and a destructive
 * action as separate `Button`s. Segments are `ButtonGroupItem` (a button) and `ButtonGroupLink` (a link); `menu` adds a chevron segment with more actions.
 * No motion: hover and pressed are static background changes.
 */
export function ButtonGroup({ label, size = "md", variant = "default", menu, stack = false, className, children, ...rest }: ButtonGroupProps) {
  const menuLabel = menu?.label ?? "More actions";
  return (
    <div role="group" aria-label={label} data-orientation="horizontal" className={cx("ds-button-group", `ds-button-group--${size}`, `ds-button-group--${variant}`, stack && "ds-button-group--stack", className)} {...rest}>
      {children}
      {menu && menu.items.length > 0 && (
        <ActionMenu label={menuLabel} items={menu.items} className="ds-button-group__item ds-button-group__item--icon ds-button-group__menu">
          <span title={menuLabel} className="ds-button-group__chevron"><Icon name="chevron" size={size === "sm" ? 14 : 16} /></span>
        </ActionMenu>
      )}
    </div>
  );
}

type SegmentProps = {
  /** Decorative Phosphor icon before the text. With no text the segment is icon-only and needs `aria-label` (also used as its `title`). */
  icon?: IconName;
};

function content(icon: IconName | undefined, children: ReactNode) {
  return <>{icon ? <Icon name={icon} size={16} /> : null}{children}</>;
}

/** One button segment of a `ButtonGroup`. It never submits a form unless you pass `type="submit"`. `loading` disables it and shows "Loading…". */
export function ButtonGroupItem({ icon, children, className, type = "button", loading = false, disabled, title, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & SegmentProps & { loading?: boolean }) {
  const iconOnly = !children && !!icon;
  return (
    <button type={type} className={cx("ds-button-group__item", iconOnly && "ds-button-group__item--icon", className)} disabled={disabled || loading} aria-busy={loading || undefined}
      title={title ?? (iconOnly ? props["aria-label"] : undefined)} {...props}>
      {loading ? "Loading…" : content(icon, children)}
    </button>
  );
}

/** One link segment of a `ButtonGroup`, for an action that navigates (keeps `href`, `target` and modifier clicks). */
export function ButtonGroupLink({ icon, children, className, title, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & SegmentProps) {
  const iconOnly = !children && !!icon;
  return (
    <a className={cx("ds-button-group__item", iconOnly && "ds-button-group__item--icon", className)} title={title ?? (iconOnly ? props["aria-label"] : undefined)} {...props}>
      {content(icon, children)}
    </a>
  );
}

/** A non-interactive segment, for a value between two buttons (for example the zoom level in `[− | 100% | +]`). */
export function ButtonGroupText({ children, className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cx("ds-button-group__item ds-button-group__text", className)} {...props}>{children}</span>;
}

/** The segment classes, for a router link (for example Next's `Link`) that must stay itself: `<Link className={buttonGroupItemClass()} href="...">`. */
export function buttonGroupItemClass({ iconOnly = false, className }: { iconOnly?: boolean; className?: string } = {}) {
  return cx("ds-button-group__item", iconOnly && "ds-button-group__item--icon", className);
}
