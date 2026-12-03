import { CV_PHOTO_ID, CV_PHOTO_PATH } from "./cv-answers";
import type { CvAnswers } from "./cv-answers";
import { getPassportRegion, parsePassportCountries } from "./passport-region";
import { cardPosition, countryCode, eligibleCountries } from "./player-detail";
import { safeUrl } from "./players";
import { savedRegions } from "./player-goals";
import { REGIONS } from "./regions";
import type { RegionMapping } from "./regions";
import { ageOn, levelTier } from "./registration";
import { footageIdOf } from "./video-files";
import { whatsappLink } from "./whatsapp";
import { PLAYER_MESSAGES_HREF } from "./messages";
import type { IconName } from "@fxp/design-system";
import { phoneCountries } from "@fxp/design-system/phone";

/**
 * Issue #232 (Portal Pack screen 11): "How clubs see you". The player's club card, its Now, Target and Passport tiles and the highlight video, for the player's own Me tab
 * and the public share page `/card/<contactId>`. Pure: the server reads the rows (`server/player-card.ts`) and this picks the values.
 * Only football facts are picked: never the CV's contact block (phone, email), references, the guardian, an address or a WhatsApp number. A missing value is "" (the card
 * shows "Not recorded").
 */
export type ClubCardData = {
  contactId: string;
  name: string;
  position: { code: string; name: string } | null;
  age: number | null;
  height: string;
  foot: string;
  nationality: { name: string; code: string } | null;
  /** The CV photo as uploaded (no cutout yet); null: the drawn avatar or silhouette. */
  photoUrl: string | null;
  now: { club: string; level: string };
  target: { level: string; regions: string[] };
  passport: { region: "EU" | "Non-EU" | ""; countries: { code: string; name: string }[] };
  /** The finished highlight video: a portal upload plays in the page (`file`), any other link opens in a new tab (`link`); null: none yet. */
  video: { kind: "file"; src: string } | { kind: "link"; href: string } | null;
};

/** The plan row the card reads: the newest new-flow registration's plan, its goals' target regions and its pathway's window 1 level. Every column may be NULL (older plans). */
export type CardPlan = { playing_level: string | null; target_country: string | null; profile_json: string | null; regions_json: string | null; window1_level: string | null };

/** The GHL profile (the player's own view already has it); only these fields are read. */
export type CardProfile = { name: string; positions: readonly string[]; age: number | null; passportCountry: readonly string[] };

/** Who the card is built for: `player` on their own Me tab (their own file routes), `public` on the share page (the share page's routes). */
export type CardAudience = "player" | "public";

export const shareCardPath = (contactId: string) => `/card/${encodeURIComponent(contactId)}`;
export const cardPhotoPath = (contactId: string) => `${shareCardPath(contactId)}/photo`;
export const cardVideoPath = (contactId: string) => `${shareCardPath(contactId)}/video`;
/** The absolute share link for "Share card": the app's own origin and the card path. */
export const shareCardUrl = (origin: string, contactId: string) => `${origin.replace(/\/+$/, "")}${shareCardPath(contactId)}`;

const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ");
const regionLabel = (value: string) => REGIONS.find(region => region.value === value)?.label ?? "";

function leadProfile(json: string | null | undefined): { nationality: string; passports: string[]; positions: string[]; dateOfBirth: string } {
  try {
    const value = JSON.parse(json ?? "null") as Record<string, unknown> | null;
    if (!value || typeof value !== "object") throw new Error("empty");
    const positions = Array.isArray(value.positions) ? value.positions.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];
    return { nationality: typeof value.nationality === "string" ? value.nationality.trim() : "", passports: parsePassportCountries(value.passports), positions, dateOfBirth: typeof value.dateOfBirth === "string" ? value.dateOfBirth.trim() : "" };
  } catch { return { nationality: "", passports: [], positions: [], dateOfBirth: "" }; }
}

/** A height typed as a bare number ("183") reads "183 cm"; anything else as typed. */
export const heightLabel = (value: string) => { const text = clean(value); return /^\d{2,3}$/.test(text) ? `${text} cm` : text; };

/** The country a nationality or country answer names, with its ISO code (lower case) for the flag, or the answer alone when it is not a known country. */
function nationalityOf(answer: string): { name: string; code: string } | null {
  const text = clean(answer);
  if (!text) return null;
  const code = countryCode(text);
  return { name: code ? phoneCountries.find(item => item.iso === code)?.name ?? text : text, code };
}

/**
 * The card's values. Order of sources: the CV answers (what clubs see on the FXP CV), then the GHL profile, then the closer form's lead profile, then the CV record's name.
 * `today` (YYYY-MM-DD) is for the age from a date of birth. `mapping` maps a country to its region (the target country's region when no regions are saved).
 */
export function clubCardData(input: {
  contactId: string; audience: CardAudience; today: string;
  answers?: CvAnswers | null; profile?: CardProfile | null; plan?: CardPlan | null; cvName?: string | null;
  videoUrl?: string | null; mapping?: RegionMapping;
}): ClubCardData {
  const { contactId, audience, answers, profile, plan } = input, lead = leadProfile(plan?.profile_json);
  const name = clean(answers?.name) || clean(profile?.name) || clean(input.cvName);
  const position = cardPosition([clean(answers?.position), ...(profile?.positions ?? []), ...lead.positions]) ?? null;
  const dob = clean(answers?.personal.dob) || lead.dateOfBirth;
  const age = ageOn(dob, input.today) ?? profile?.age ?? null;
  const passports = profile?.passportCountry.length ? [...profile.passportCountry] : lead.passports.length ? lead.passports : parsePassportCountries(clean(answers?.personal.passport));
  const countries = eligibleCountries(passports);
  const nationality = nationalityOf(lead.nationality) ?? (countries[0] ? { name: countries[0].name, code: countries[0].code } : nationalityOf(passports[0] ?? ""));
  const photoId = answers?.photoFileId && CV_PHOTO_ID.test(answers.photoFileId) ? answers.photoFileId : null;
  const photoUrl = photoId ? (audience === "public" ? cardPhotoPath(contactId) : `${CV_PHOTO_PATH}${photoId}`) : null;
  // Target: window 1 level, then the ticked regions; an older plan with no regions shows its target country's region.
  const regions = savedRegions(plan?.regions_json).map(regionLabel).filter(Boolean);
  const country = clean(plan?.target_country).toUpperCase(), countryRegion = /^[A-Z]{2}$/.test(country) && input.mapping ? input.mapping(country) : null;
  const rawVideo = clean(input.videoUrl);
  const video: ClubCardData["video"] = !rawVideo ? null
    : footageIdOf(rawVideo) ? { kind: "file", src: audience === "public" ? cardVideoPath(contactId) : rawVideo }
    : safeUrl(rawVideo) ? { kind: "link", href: safeUrl(rawVideo) } : null;
  return {
    contactId, name, position, age,
    height: heightLabel(answers?.personal.height ?? ""), foot: clean(answers?.personal.foot),
    nationality, photoUrl,
    now: { club: clean(answers?.personal.currentClub), level: levelTier(plan?.playing_level) ?? "" },
    target: { level: levelTier(plan?.window1_level) ?? "", regions: regions.length ? regions : countryRegion ? [regionLabel(countryRegion)].filter(Boolean) : [] },
    passport: { region: getPassportRegion(passports), countries },
    video,
  };
}

/**
 * "Contact via FXP" (issue #232): always FXP, never the player. Issue #364: on the player's own card it is the player's portal Messages (the card is on Me, open only after
 * the payment), never WhatsApp. The club-facing card: the WhatsApp link of SUPPORT_WHATSAPP with a prefilled message naming the player and the card, else a mailto: of the
 * first email in SUPPORT_CONTACT, else null (the action is hidden).
 */
export function contactViaFxp(input: { whatsapp: string | null | undefined; contact: string | null | undefined; audience: CardAudience; playerName: string; cardUrl: string }): string | null {
  if (input.audience === "player") return PLAYER_MESSAGES_HREF;
  const name = clean(input.playerName);
  const message = `Hi FXP, I saw the player card${name ? ` of ${name}` : ""} and would like to know more. ${input.cardUrl}`.trim();
  const whatsapp = whatsappLink(input.whatsapp, message);
  if (whatsapp) return whatsapp;
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(input.contact ?? "")?.[0];
  return email ? `mailto:${email}?subject=${encodeURIComponent(name ? `Player card: ${name}` : "Player card")}&body=${encodeURIComponent(message)}` : null;
}

/** The icon of a "Contact via FXP" link: a page here (Messages), an email, else the club-facing WhatsApp. */
export function contactIcon(href: string): IconName {
  return href.startsWith("/") ? "messages" : href.startsWith("mailto:") ? "mail" : "whatsapp";
}
/** Only web links open in a new tab; Messages and a mailto: open in place. */
export const contactOpensNewTab = (href: string) => /^https?:\/\//i.test(href);

/** Issue #384: the share page's unfurl (WhatsApp, email). A 1200x630 image (`CARD_OG_IMAGE`) shows what the card shows, never contact details. */
export const CARD_OG_IMAGE = { url: "/og/player-card.png", width: 1200, height: 630, alt: "FUTXPERFORM player card" } as const;

/**
 * Issue #384: the share page's title and description, from the public card's fields only (position, age, nationality); never a contact field.
 * "Sam Doe · Player card · FUTXPERFORM" and "Striker · 21 · Spain". `base` (the runtime APP_URL) makes the image and page URLs absolute; without it they stay relative.
 */
export function clubCardMetadata(card: Pick<ClubCardData, "contactId" | "name" | "position" | "age" | "nationality">, base?: string) {
  const name = clean(card.name);
  const title = `${name ? `${name} · ` : ""}Player card · FUTXPERFORM`;
  const description = [card.position?.name, card.age === null ? "" : String(card.age), card.nationality?.name].map(part => clean(part ?? "")).filter(Boolean).join(" · ") || "Player card";
  let metadataBase: URL | undefined;
  try { metadataBase = base ? new URL(base) : undefined; } catch { metadataBase = undefined; }
  const url = shareCardPath(card.contactId);
  return {
    title, description, metadataBase,
    openGraph: { type: "profile" as const, siteName: "FUTXPERFORM", title, description, url, images: [CARD_OG_IMAGE] },
    twitter: { card: "summary_large_image" as const, title, description, images: [CARD_OG_IMAGE.url] },
  };
}

/** Download CV (issue #232): the approved FXP CV through the player's own file route; disabled with a reason until approved; hidden when there is no CV record. */
export type CvDownload = { state: "ready"; href: string } | { state: "disabled"; reason: string } | { state: "hidden" };
export const CV_NOT_APPROVED = "Your CV is not approved yet";
export function cvDownload(cv: { status: string } | null | undefined): CvDownload {
  if (!cv) return { state: "hidden" };
  return cv.status === "approved" ? { state: "ready", href: "/api/player/cv/file?download=1" } : { state: "disabled", reason: CV_NOT_APPROVED };
}
