import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ComponentProps } from "react";
import { Icon, type IconName } from "./icons";
import { cx } from "./utils";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "clear";
export type ButtonSize = "small" | "medium" | "large";
type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean; /** Decorative Phosphor icon before the text; hidden while `loading`. */ icon?: IconName };

const variantClass: Record<ButtonVariant, string> = { primary: "btn-primary", secondary: "btn-secondary", destructive: "btn-destructive", clear: "btn-clear" };
const sizeClass: Record<ButtonSize, string> = { small: "btn-sm", medium: "", large: "btn-lg" };
const iconSize: Record<ButtonSize, number> = { small: 14, medium: 16, large: 18 };

/** The classes of a `Button`, for a link that must stay a link but look like a button: `<Link className={buttonClass({ variant: "secondary" })} href="...">`. */
export function buttonClass({ variant = "primary", size = "medium", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cx("btn", variantClass[variant], sizeClass[size], className);
}

/** `primary` is filled gold, `secondary` outlined neutral, `destructive` filled red and `clear` has no fill or border until hover. Like a native button it submits its form unless you pass `type="button"`. */
export function Button({ variant = "primary", size = "medium", loading = false, icon, className, children, disabled, ...props }: ButtonProps) {
  return (
    <button className={buttonClass({ variant, size, className })} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? "Loading…" : <>{icon ? <Icon name={icon} size={iconSize[size]} /> : null}{children}</>}
    </button>
  );
}

/** Round, borderless button for a single glyph such as ×. Needs an accessible name. */
export function IconButton({ className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { "aria-label": string }) {
  return <button type={type} className={cx("btn", "btn-icon", className)} {...props} />;
}

/** Square icon-only link that looks like `IconButton`; `href` null renders a disabled placeholder. */
export function IconLink({ href, className, children, ...props }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string | null; "aria-label": string }) {
  if (!href) return <span className={cx("btn", "btn-icon", "is-disabled", className)} aria-disabled="true" role="link" {...(props as object)}>{children}</span>;
  return <a href={href} className={cx("btn", "btn-icon", className)} target="_blank" rel="noopener noreferrer" {...props}>{children}</a>;
}
