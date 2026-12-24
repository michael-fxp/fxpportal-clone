import { NotePencil, PlayCircle, ArrowsInLineVertical, ArrowsOutLineVertical, CurrencyEur, HandCoins, ArrowsLeftRight, ClipboardText, Quotes, Trophy, WhatsappLogo, ArrowSquareOut, Clock, Bell, Check, Command, Copy, Info, Pause, PencilSimple, UserPlus, Warning, CalendarBlank, CaretDoubleLeft, CaretDoubleRight, CaretDown, CaretLeft, CaretUp, CaretRight, ChartBar, ChatCircle, Eye, EyeSlash, FileText, FunnelSimple, Gear, Handshake, Image, List, MagnifyingGlass, Plus, SidebarSimple, SquaresFour, Stack, User, Users, UploadSimple, X, ArrowsDownUp, DotsThree, FolderSimple, CurrencyDollar, ShoppingCart, Paperclip, DownloadSimple, TrendUp, TrendDown, Envelope, Globe, MapPin, Star, Heart, ArrowUpRight, Lightning, Kanban, Table, ChartLine, ChartPie, Briefcase, Receipt, Target, Wallet, Truck, House, FileImage, FilePdf, Lock, FileArchive, FileDoc, DotsSixVertical, CheckCircle, Play, ArrowCounterClockwise, Bank, Moon, Sun, XCircle, Tag, PaperPlaneTilt, UserCheck, ArrowLeft, ArrowRight, Flag, FilmStrip, Scissors, WarningCircle, Checks, ArrowClockwise, MapTrifold, YoutubeLogo, GoogleDriveLogo, Link, ArrowUUpLeft, BellSlash, BookOpen, MagnifyingGlassPlus, MagnifyingGlassMinus, Minus, Archive, ShareNetwork, CircleDashed, CornersOut, Lightbulb, Camera, TShirt, Trash, VideoCamera, IdentificationCard, Megaphone, ShieldCheck, Crown, Sparkle, DoorOpen, ArrowCircleRight, LockSimple, Columns, BookmarkSimple, FileCsv, UsersThree, SpeakerSlash, SpeakerHigh, UserMinus, FileDashed, VideoCameraSlash, SealCheck, ChatCircleDots } from "@phosphor-icons/react/ssr";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";

/**
 * All icons in this package come from Phosphor (https://phosphoricons.com). Add new ones here, by name, instead of drawing inline SVG, and render them with `<Icon name>`
 * (./icons.tsx). Issue #660: this full map is about 87 KB gzip, so only server components and the `FullIconMap` provider import it; client code on the sign-in pages
 * gets the small set in ./icon-core.ts (see ./icons.tsx).
 */
export const icons = {
  "expand-all": ArrowsOutLineVertical, "collapse-all": ArrowsInLineVertical,
  "external-link": ArrowSquareOut, clock: Clock, dashboard: SquaresFour, players: Users, assets: Image, requests: FileText, partners: Handshake, messages: ChatCircle, settings: Gear,
  users: User, user: User, workspaces: Stack, bell: Bell, search: MagnifyingGlass, collapse: SidebarSimple, chevron: CaretDown, "chevron-up": CaretUp, "chevrons-left": CaretDoubleLeft, "chevrons-right": CaretDoubleRight, plus: Plus, menu: List,
  close: X, "zoom-in": MagnifyingGlassPlus, "zoom-out": MagnifyingGlassMinus, minus: Minus, archive: Archive, share: ShareNetwork, opportunities: ChartBar, calendar: CalendarBlank, eye: Eye, "eye-off": EyeSlash, filter: FunnelSimple, sort: ArrowsDownUp,
  left: CaretLeft, right: CaretRight, upload: UploadSimple, fullscreen: CornersOut, more: DotsThree, copy: Copy, command: Command, check: Check, pause: Pause, "user-plus": UserPlus, edit: PencilSimple, warning: Warning, info: Info,
  folder: FolderSimple, currency: CurrencyDollar, cart: ShoppingCart, paperclip: Paperclip, download: DownloadSimple, "trend-up": TrendUp, "trend-down": TrendDown,
  mail: Envelope, whatsapp: WhatsappLogo, globe: Globe, "map-pin": MapPin, star: Star, heart: Heart, "arrow-up-right": ArrowUpRight, bolt: Lightning, board: Kanban, table: Table, columns: Columns, bookmark: BookmarkSimple, "file-csv": FileCsv, cards: SquaresFour,
  "chart-line": ChartLine, "chart-pie": ChartPie, briefcase: Briefcase, receipt: Receipt, target: Target, wallet: Wallet, truck: Truck, home: House,
  "file-image": FileImage, "file-pdf": FilePdf, "file-archive": FileArchive, "file-doc": FileDoc, drag: DotsSixVertical, "check-circle": CheckCircle, tag: Tag, "paper-plane": PaperPlaneTilt, "user-check": UserCheck, play: Play, renew: ArrowCounterClockwise, lock: Lock, bank: Bank, moon: Moon, sun: Sun, "x-circle": XCircle, "warning-circle": WarningCircle, checks: Checks, refresh: ArrowClockwise,
  "arrow-left": ArrowLeft, "arrow-right": ArrowRight, flag: Flag, film: FilmStrip, scissors: Scissors, map: MapTrifold, "arrow-u-turn-left": ArrowUUpLeft, "bell-slash": BellSlash, "youtube-logo": YoutubeLogo, "google-drive-logo": GoogleDriveLogo, link: Link, book: BookOpen, "circle-dashed": CircleDashed, lightbulb: Lightbulb, camera: Camera, "t-shirt": TShirt, trash: Trash, "video-camera": VideoCamera, trophy: Trophy, quotes: Quotes, checkins: ClipboardText, membership: IdentificationCard, "file-text": FileText, megaphone: Megaphone, shield: ShieldCheck,
  crown: Crown, sparkle: Sparkle, "door-open": DoorOpen, "arrow-circle-right": ArrowCircleRight, "lock-simple": LockSimple,
  // Issue #344: the Payment tasks page (nav), a convert task and a refund or credit.
  "hand-coins": HandCoins, "currency-eur": CurrencyEur, "arrows-left-right": ArrowsLeftRight,
  // Portal issue #375: group chats (a group conversation, mute and unmute a member, remove a member).
  group: UsersThree, mute: SpeakerSlash, unmute: SpeakerHigh, "user-minus": UserMinus,
  // Portal issue #419: the staff inbox's New message button.
  "new-message": NotePencil,
  // Issue #473: the partner player modal's empty CV and video panels.
  "file-dashed": FileDashed, "video-slash": VideoCameraSlash,
  // Issue #563: the gold "verified" seal by the FUTXPERFORM Team on the player's Messages screens.
  "seal-check": SealCheck,
  // The sign-in screens' support feature (the auth shell statement).
  "chat-dots": ChatCircleDots,
  // The Shortlist form's video highlight row.
  "play-circle": PlayCircle,
} satisfies Record<string, PhosphorIcon>;

export type IconName = keyof typeof icons;
/** Glyphs by name: the full map, or a subset such as `coreIcons`. */
export type IconGlyphs = Partial<Record<IconName, PhosphorIcon>>;
