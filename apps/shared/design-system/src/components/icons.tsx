import { ArrowSquareOut, Clock, Bell, Check, Command, Copy, Info, Pause, PencilSimple, UserPlus, Warning, CalendarBlank, CaretDown, CaretLeft, CaretUp, CaretRight, ChartBar, ChatCircle, Eye, EyeSlash, FileText, FunnelSimple, Gear, Handshake, Image, List, MagnifyingGlass, Plus, SidebarSimple, SquaresFour, Stack, User, Users, UploadSimple, X, ArrowsDownUp, DotsThree } from "@phosphor-icons/react/ssr";
import type { Icon as PhosphorIcon, IconWeight } from "@phosphor-icons/react";

/**
 * All icons in this package come from Phosphor (https://phosphoricons.com). Add new ones here, by name,
 * instead of drawing inline SVG.
 */
const icons = {
  "external-link": ArrowSquareOut, clock: Clock, dashboard: SquaresFour, players: Users, assets: Image, requests: FileText, partners: Handshake, messages: ChatCircle, settings: Gear,
  users: User, workspaces: Stack, bell: Bell, search: MagnifyingGlass, collapse: SidebarSimple, chevron: CaretDown, "chevron-up": CaretUp, plus: Plus, menu: List,
  close: X, opportunities: ChartBar, calendar: CalendarBlank, eye: Eye, "eye-off": EyeSlash, filter: FunnelSimple, sort: ArrowsDownUp,
  left: CaretLeft, right: CaretRight, upload: UploadSimple, more: DotsThree, copy: Copy, command: Command, check: Check, pause: Pause, "user-plus": UserPlus, edit: PencilSimple, warning: Warning, info: Info,
} satisfies Record<string, PhosphorIcon>;

export type IconName = keyof typeof icons;

/** Phosphor icon by name. Decorative unless given an aria-label. */
export function Icon({ name, size = 20, weight = "regular", className, ...props }: { name: IconName; size?: number; weight?: IconWeight; className?: string; "aria-label"?: string }) {
  const Glyph = icons[name];
  return <Glyph size={size} weight={weight} className={className} aria-hidden={props["aria-label"] ? undefined : true} {...props} />;
}
