import { cx, initials } from "./utils";
import type { ChartTone } from "./charts";
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from "./ui/avatar";
import { avatarArt, playerAvatarArt } from "./avatar-art";

// Issue #660: not a client module (unlike ./people.tsx), so a server component's avatar draws its DiceBear art on the server and the page loads no DiceBear code.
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
