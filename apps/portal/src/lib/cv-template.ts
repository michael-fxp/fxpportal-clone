import type { CvAnswers, CvLanguageLevel } from "./cv-answers";
import { generatorDate } from "./cv-answers";
import { safeUrl } from "./players";

/**
 * Issue #182: FXP-branded CV template contract.
 * Pure mapping from submitted `CvAnswers` + optional approved highlight video link to the FXP template fields.
 * Never includes personal email, phone, WhatsApp, or reference contact details.
 */
export const FXP_BRAND_NAME = "FUTXPERFORM";
export const FXP_ENQUIRIES_EMAIL = "players@futxperform.com";
export const FXP_CONTACT_BLOCK = `Player enquiries: ${FXP_ENQUIRIES_EMAIL}`;
export const FXP_FOOTER = "Profile prepared by FUTXPERFORM.";
export const FXP_VIDEO_PENDING = "Highlight video: Pending";

export type FxpCvStats = { season: string; appearances: string; goals: string; assists: string };
export type FxpCvReference = { name: string; role: string };

export type FxpCvTemplateData = {
  brand: typeof FXP_BRAND_NAME;
  name: string;
  position: string;
  dob: string;
  nationality: string;
  placeOfBirth: string;
  currentClub: string;
  height: string;
  weight: string;
  foot: string;
  stats: FxpCvStats;
  clubs: { name: string; country: string; years: string }[];
  /** Issue #365: the level by name (Basic, Conversational, Fluent, Native). */
  languages: { name: string; level: CvLanguageLevel | null }[];
  achievementTitle: string;
  achievements: string[];
  aboutMe: string;
  references: FxpCvReference[];
  contactBlock: typeof FXP_CONTACT_BLOCK;
  enquiriesEmail: typeof FXP_ENQUIRIES_EMAIL;
  footer: typeof FXP_FOOTER;
  highlightVideoUrl: string;
  highlightVideoLabel: string;
};

/**
 * Builds the FXP-branded CV data from player form answers.
 * Explicitly omits `answers.contact` (personal email/phone/WhatsApp) and strips `phone`/`email` from `answers.references`.
 */
export function buildFxpCvTemplate(answers: CvAnswers, options: { highlightVideoUrl?: string | null } = {}): FxpCvTemplateData {
  const videoUrl = safeUrl(options.highlightVideoUrl ?? "");
  const stats: FxpCvStats = {
    season: answers.stats?.season?.trim() ?? "",
    appearances: answers.stats?.appearances?.trim() ?? "",
    goals: answers.stats?.goals?.trim() ?? "",
    assists: answers.stats?.assists?.trim() ?? "",
  };
  return {
    brand: FXP_BRAND_NAME,
    name: answers.name.trim(),
    position: answers.position.trim(),
    dob: generatorDate(answers.personal.dob.trim()),
    nationality: answers.personal.passport.trim(),
    placeOfBirth: answers.personal.pob.trim(),
    currentClub: answers.personal.currentClub.trim() || "Free Agent",
    height: answers.personal.height.trim(),
    weight: answers.personal.weight.trim(),
    foot: answers.personal.foot.trim(),
    stats,
    clubs: answers.clubs.filter(c => c.name || c.country || c.years).map(c => ({ name: c.name.trim(), country: c.country.trim(), years: c.years.trim() })),
    languages: answers.languages.filter(l => l.name || l.level !== null).map(l => ({ name: l.name.trim(), level: l.level })),
    achievementTitle: answers.achievementTitle.trim() || "Achievements",
    achievements: answers.achievements.map(a => a.trim()).filter(Boolean),
    aboutMe: answers.aboutMe.trim(),
    // Never include personal phone or email for references on the club-facing CV.
    references: answers.references.filter(r => r.name || r.role).map(r => ({ name: r.name.trim(), role: r.role.trim() })),
    contactBlock: FXP_CONTACT_BLOCK,
    enquiriesEmail: FXP_ENQUIRIES_EMAIL,
    footer: FXP_FOOTER,
    highlightVideoUrl: videoUrl,
    highlightVideoLabel: videoUrl || FXP_VIDEO_PENDING,
  };
}

/** A clean download/display filename for the generated FXP CV PDF. */
export function fxpCvFileName(playerName: string, versionNumber?: number): string {
  const slug = playerName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "player";
  return versionNumber ? `fxp-cv-${slug}-v${versionNumber}.pdf` : `fxp-cv-${slug}.pdf`;
}
