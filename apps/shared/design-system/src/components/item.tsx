import { Children } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import type { StatusTone } from "./status-badge";
import { Separator } from "./ui/separator";
import { cx } from "./utils";

export type ItemVariant = "default" | "outline" | "muted";
export type ItemSize = "default" | "sm";

/** A list of Items: a real list (`ul`), each child in its own `li`. Empty children (`false`, `null`) leave no empty row. */
export function ItemGroup({ children, className, columns = 1, ...rest }: HTMLAttributes<HTMLUListElement> & { /** 2 lays the items out in two columns from 640px wide up (a lone last item spans both); one column below that. */ columns?: 1 | 2 }) {
  return <ul role="list" className={cx("fxp-item-group", columns === 2 && "fxp-item-group--2", className)} {...rest}>{Children.toArray(children).map((child, index) => <li key={index}>{child}</li>)}</ul>;
}

export type ItemProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  /** `default` has no border, `outline` has a border, `muted` is filled. */
  variant?: ItemVariant; size?: ItemSize;
  /** Colors the icon and the border or fill. The title and description must say the same thing: the tone never carries meaning alone. */
  tone?: StatusTone;
  /** Short form: these props render the parts below for you. Children are added after them. */
  icon?: IconName; title?: ReactNode; description?: ReactNode; actions?: ReactNode;
};

/**
 * A row with an icon, a title, a short description and optional actions, for statements that are read one by one (what an action does, what needs attention).
 * Use the short form for the common case, or compose `ItemMedia`, `ItemContent`, `ItemTitle`, `ItemDescription` and `ItemActions` for anything else.
 */
export function Item({ variant = "default", size = "default", tone = "neutral", icon, title, description, actions, className, children, ...rest }: ItemProps) {
  const text = title !== undefined || description !== undefined;
  return (
    <div className={cx("fxp-item", `fxp-item--${variant}`, `fxp-item--${tone}`, size === "sm" && "fxp-item--sm", className)} {...rest}>
      {icon && <ItemMedia><Icon name={icon} size={size === "sm" ? 18 : 20} /></ItemMedia>}
      {text && <ItemContent>{title !== undefined && <ItemTitle>{title}</ItemTitle>}{description !== undefined && <ItemDescription>{description}</ItemDescription>}</ItemContent>}
      {actions && <ItemActions>{actions}</ItemActions>}
      {children}
    </div>
  );
}

/** The icon slot. The icon inside is decorative (the `Icon` component hides it from assistive technology). */
export function ItemMedia({ children, className, ...rest }: HTMLAttributes<HTMLSpanElement>) { return <span className={cx("fxp-item__media", className)} {...rest}>{children}</span>; }
export function ItemContent({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) { return <div className={cx("fxp-item__content", className)} {...rest}>{children}</div>; }
export function ItemTitle({ children, className, ...rest }: HTMLAttributes<HTMLParagraphElement>) { return <p className={cx("fxp-item__title", className)} {...rest}>{children}</p>; }
export function ItemDescription({ children, className, ...rest }: HTMLAttributes<HTMLParagraphElement>) { return <p className={cx("fxp-item__description", className)} {...rest}>{children}</p>; }
/** Right-hand side: a button, a badge or a link. It drops under the text on narrow widths. */
export function ItemActions({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) { return <div className={cx("fxp-item__actions", className)} {...rest}>{children}</div>; }
/** A line between items, on the shadcn/Radix Separator (still an `hr`). */
export function ItemSeparator({ className, ...rest }: HTMLAttributes<HTMLHRElement>) { return <Separator asChild><hr className={cx("fxp-item-separator", className)} {...rest} /></Separator>; }
