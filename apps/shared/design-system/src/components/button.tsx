import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { cx } from "./utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "text" | "danger";
export type ButtonSize = "small" | "medium" | "large";
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean };

const variantClass: Record<ButtonVariant, string> = { primary: "", secondary: "btn-outline", outline: "btn-outline", text: "btn-text", danger: "btn-danger" };
const sizeClass: Record<ButtonSize, string> = { small: "btn-sm", medium: "", large: "btn-lg" };

/** Onboarding button. `primary` is the filled gold button; `secondary` is an alias of `outline`. Like a native button it submits its form unless you pass `type="button"`. */
export function Button({ variant = "primary", size = "medium", loading = false, className, children, disabled, ...props }: ButtonProps) {
  return (
    <button className={cx("btn", variantClass[variant], sizeClass[size], className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? "Loading…" : children}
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
