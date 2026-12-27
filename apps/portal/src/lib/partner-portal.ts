/** Issue #268: the words of the partner portal (/partner). Pure, shared by the page and its tests. */
export const PARTNER_COPY = {
  title: "Welcome",
  intro: "This is your FUTXPERFORM partner portal.",
  playersTitle: "My players",
  playersIntro: "The players FUTXPERFORM has assigned to you. Open a player to see their CV and highlight video.",
  noPlayers: "No players are assigned to you yet. FUTXPERFORM will add them here.",
  open: "Open",
  back: "My players",
  details: "Player",
  cvTitle: "CV",
  cvReady: "CV ready",
  cvMissing: "CV not available",
  cvMissingText: "The CV of this player is not available yet.",
  videoTitle: "Highlight video",
  videoReady: "Video ready",
  videoMissing: "Video not ready",
  videoMissingText: "The highlight video of this player is not ready yet.",
  position: "Position",
  age: "Age",
  passport: "Passport",
  level: "Level",
  unknown: "Not given",
  opportunitiesTitle: "Opportunities",
  opportunitiesIntro: "Send us an opportunity at a club you work with, and follow its status.",
  opportunitiesOpen: "Send an opportunity",
  support: "Questions? Contact the FUTXPERFORM team.",
  // Issue #473: the table, its search and the player modal.
  search: "Search players",
  noMatch: "No players match your search.",
  openPlayer: "Open player",
  cvEmptyTitle: "CV unavailable",
  facts: "Player facts",
  signOut: "Sign out",
} as const;

/**
 * Issue #268, slice B: what a partner may see of one assigned player, and nothing else (the allow-list). `ref` is the assignment's random reference (migration 0081),
 * never the GHL contact id. No email, phone, WhatsApp, guardian, contact id, file key, `/cv/…` or `/card/…` link. `server/partner-portal.ts` builds it field by field.
 */
export type PartnerPlayer = {
  ref: string;
  name: string;
  position: string;
  age: number | null;
  passport: "EU" | "Non-EU" | "";
  level: string;
  cv: boolean;
  video: boolean;
};
export const PARTNER_PLAYER_FIELDS = ["ref", "name", "position", "age", "passport", "level", "cv", "video"] as const satisfies readonly (keyof PartnerPlayer)[];

/** An assignment reference: 32 lower-case hex characters (migration 0081). Anything else is not found. */
export const PARTNER_REF = /^[0-9a-f]{32}$/;
export const partnerPlayerPath = (ref: string) => `/partner/players/${ref}`;
export const partnerCvPath = (ref: string) => `/api/partner/players/${ref}/cv`;
export const partnerVideoPath = (ref: string) => `/api/partner/players/${ref}/video`;

/** Issue #473: what the My players search matches: the name, position, passport and level (never the ref). */
export const partnerPlayerSearchText = (player: Pick<PartnerPlayer, "name" | "position" | "passport" | "level">) =>
  [player.name, player.position, player.passport, player.level].filter(Boolean).join(" ");
/** The tone of a passport chip: EU blue, Non-EU amber. */
export const partnerPassportTone = (passport: PartnerPlayer["passport"]) => passport === "EU" ? "info" : passport === "Non-EU" ? "warning" : "neutral";
/** The tone of a level chip: Entry Pro gold, Semi Pro and High Semi Pro green, any other level neutral. */
export const partnerLevelTone = (level: string) => level === "Entry Pro" ? "gold" : level === "Semi Pro" || level === "High Semi Pro" ? "success" : "neutral";

/** Audit actions of slice B, written at most once per ref and kind every 10 minutes (a video plays through many range requests). */
export const PARTNER_OPEN_WINDOW_MS = 10 * 60 * 1000;

/** The partner invitation email (sent through the one player-invite mailer, `issueInvitation`). The link works as long as any link with no held date (issue #595, R3 4.4). */
export const PARTNER_INVITE_SUBJECT = "Your FUTXPERFORM partner login";
export const PARTNER_INVITE_INTRO = "FUTXPERFORM has made you a partner login. Choose your own password to open your partner portal.";
export const PARTNER_INVITE_PREHEADER = "Set your password to open your FUTXPERFORM partner portal.";
