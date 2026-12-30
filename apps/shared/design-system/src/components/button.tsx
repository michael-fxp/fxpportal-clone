import type { AnchorHTMLAttributes, ComponentProps, MouseEvent } from "react";
import { Icon, type IconName } from "./icons";
import { Button as ButtonPrimitive, buttonVariants } from "./ui/button";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "clear";
export type ButtonSize = "small" | "medium" | "large";
/** Issue #300: one move of the button icon about every 3.2s, CSS only, styled inside the player frame only and still under reduced motion. zap (lightning, crown), pop (check), fly (paper plane), twinkle (sparkle), nudge (door, arrow), spin (refresh), drop (download). */
export type ButtonIconMotion = "zap" | "pop" | "fly" | "twinkle" | "nudge" | "spin" | "drop";
type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize;
  /** Working, with the words "Loading…": off, marked busy, and still holding the keyboard focus. */ loading?: boolean;
  /** Working, with its own words (say what it is doing: "Sending…"): the same off state as `loading`. */ busy?: boolean;
  /** Decorative Phosphor icon before the text; hidden while `loading`. */ icon?: IconName;
  /** Animates `icon` (player frame only, issue #300); ignored without an icon. */ motion?: ButtonIconMotion };

const iconSize: Record<ButtonSize, number> = { small: 14, medium: 16, large: 18 };

/** The classes of a `Button`, for a link that must stay a link but look like a button: `<Link className={buttonClass({ variant: "secondary" })} href="...">`. */
export function buttonClass({ variant = "primary", size = "medium", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return buttonVariants({ variant, size, className });
}

/**
 * Issue #898: a working button is `aria-disabled`, not natively `disabled`, which can drop the keyboard focus. The look is the disabled one (`button.css`, `auth.css`).
 * `offState` gives the attributes (spread them before the caller's own), and `ignorePress` is the press handler while it works: stopping the press of a submit button also stops
 * its form, so Enter in a field sends nothing.
 */
export const offState = (working: boolean, disabled: boolean | undefined) => (working ? { "aria-disabled": true, "aria-busy": true } as const : { disabled, "aria-busy": undefined });
export const ignorePress = (event: MouseEvent) => event.preventDefault();

/** `primary` is filled gold, `secondary` outlined neutral, `destructive` filled red and `clear` has no fill or border until hover. Like a native button it submits its form unless you pass `type="button"`. */
export function Button({ variant = "primary", size = "medium", loading = false, busy = false, icon, motion, children, disabled, onClick, ...props }: ButtonProps) {
  const working = loading || busy;
  return (
    <ButtonPrimitive variant={variant} size={size} {...offState(working, disabled)} {...props} onClick={working ? ignorePress : onClick}>
      {loading ? "Loading…" : <>{icon ? <Icon name={icon} size={iconSize[size]} className={motion ? `ds-icon-motion ds-icon-motion--${motion}` : undefined} /> : null}{children}</>}
    </ButtonPrimitive>
  );
}

/**
 * Issue #300: the decorative, optionally animated icon of a link styled with `buttonClass()` (a link cannot take `Button`'s `icon` prop):
 * `<Link className={buttonClass()} href="..."><ButtonIcon name="bolt" motion="zap" />Secure my spot</Link>`. The move plays only inside the player frame.
 */
export function ButtonIcon({ name, motion, size = "medium" }: { name: IconName; motion?: ButtonIconMotion; size?: ButtonSize }) {
  return <Icon name={name} size={iconSize[size]} className={motion ? `ds-icon-motion ds-icon-motion--${motion}` : undefined} />;
}

/** Round, borderless button for a single glyph such as ×. Needs an accessible name. */
export function IconButton({ type = "button", ...props }: ComponentProps<"button"> & { "aria-label": string }) {
  return <ButtonPrimitive variant={null} size="icon" type={type} {...props} />;
}

/** Square icon-only link that looks like `IconButton`; `href` null renders a disabled placeholder. */
export function IconLink({ href, className, children, ...props }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string | null; "aria-label": string }) {
  if (!href) return <ButtonPrimitive asChild variant={null} size="icon" className={["is-disabled", className].filter(Boolean).join(" ")}><span aria-disabled="true" role="link" {...(props as object)}>{children}</span></ButtonPrimitive>;
  return <ButtonPrimitive asChild variant={null} size="icon" className={className}><a href={href} target="_blank" rel="noopener noreferrer" {...props}>{children}</a></ButtonPrimitive>;
}
