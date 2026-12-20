import { ArrowClockwise, ArrowRight, CaretDown, CaretUp, Check, CheckCircle, Checks, Copy, Envelope, Eye, EyeSlash, Info, MapPin, Moon, PaperPlaneTilt, Sun, UploadSimple, Warning, WarningCircle, X } from "@phosphor-icons/react/ssr";
import type { IconGlyphs } from "./icon-map";

/**
 * Issue #660: the icons that client components draw on the sign-in pages (`(auth)`: the theme toggle, password fields, alerts, auth actions, the /pay form). They are the
 * default map of every client `<Icon>`, so they cost about 13 KB gzip instead of the full map's 87 KB. A name that is not here still draws: it loads the full map
 * (./icons.tsx). Each entry must be the same glyph as in ./icon-map.ts (tests/icons.test.tsx).
 */
export const coreIcons = {
  sun: Sun, moon: Moon, eye: Eye, "eye-off": EyeSlash, check: Check, copy: Copy, "arrow-right": ArrowRight, warning: Warning, "warning-circle": WarningCircle, info: Info,
  checks: Checks, "check-circle": CheckCircle, chevron: CaretDown, "chevron-up": CaretUp, upload: UploadSimple, close: X, "map-pin": MapPin, mail: Envelope,
  "paper-plane": PaperPlaneTilt, refresh: ArrowClockwise,
} satisfies IconGlyphs;
