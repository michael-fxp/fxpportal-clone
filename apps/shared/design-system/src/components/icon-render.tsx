import type { Icon as PhosphorIcon, IconWeight } from "@phosphor-icons/react";
import type { IconName } from "./icon-map";

export type IconProps = { name: IconName; size?: number; weight?: IconWeight; className?: string; "aria-label"?: string };

/** One glyph with the `<Icon>` defaults: 20 px, regular weight, decorative unless given an aria-label. */
export function renderIcon(Glyph: PhosphorIcon, { name: _name, size = 20, weight = "regular", className, ...props }: IconProps) {
  return <Glyph size={size} weight={weight} className={className} aria-hidden={props["aria-label"] ? undefined : true} {...props} />;
}
