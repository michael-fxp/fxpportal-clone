import { ageOn } from "./registration";

/**
 * Issue #795 (epic #787): the personal referral link. Pure parts shared by the server, the cards and the tests.
 * The link is `/r/<code>` on the portal. The code is random and holds no name or contact detail. The short link forwards to the GHL application form with the code in the
 * `REFERRAL_PARAM` URL parameter, which fills a hidden custom field of the same key; the portal reads the form submission back from GHL when the application arrives.
 */
export const REFERRAL_PARAM = "referral_code";
/** The unique key GHL gives the hidden contact field. */
export const REFERRAL_FIELD_KEY = `contact.${REFERRAL_PARAM}`;

/** Lower case, with no 0, 1, i, l or o, so a code read aloud is not misread. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789", CODE_LENGTH = 10;
const CODE = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`);

export function newReferralCode(): string {
  let code = "";
  // Bytes past the last whole multiple of the alphabet are dropped, so every letter is equally likely.
  const limit = 256 - (256 % ALPHABET.length);
  while (code.length < CODE_LENGTH) for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2))) if (byte < limit && code.length < CODE_LENGTH) code += ALPHABET[byte % ALPHABET.length];
  return code;
}

/** A code as typed, pasted or read from GHL, or null when it cannot be one. */
export function referralCode(value: unknown): string | null {
  const code = typeof value === "string" ? value.trim().toLowerCase() : "";
  return CODE.test(code) ? code : null;
}

export const referralUrl = (baseUrl: string, code: string) => new URL(`/r/${code}`, baseUrl).href;

/** Where the short link forwards to. Its own parameters stay; a code that cannot be one is left out, so a friend with a broken link still reaches the form. */
export function referralFormUrl(formUrl: string, code: string | null): string {
  const url = new URL(formUrl);
  if (code) url.searchParams.set(REFERRAL_PARAM, code);
  return url.href;
}

export const REFERRAL_COPY = {
  title: "Refer a friend",
  player: "Share your personal link. When a friend applies with it, we know you sent them.",
  guardian: (child: string) => `Share the personal link of ${child}. When a friend applies with it, we know who sent them. Only you see this link, not your child.`,
  adultChild: (child: string) => `Share the personal link of ${child}. When a friend applies with it, we know who sent them.`,
  label: "Personal application link",
  share: (url: string) => `Apply to FUTXPERFORM with this link: ${url}`,
} as const;

/** WhatsApp with the message ready and no number, so the person picks the chat. */
export const referralWhatsappUrl = (url: string) => `https://wa.me/?text=${encodeURIComponent(REFERRAL_COPY.share(url))}`;

/** Why an application is not attributed (`referral_applications.rejected_reason`), in the order they are checked. */
export const REFERRAL_REJECTIONS = ["unknown_code", "own_link", "earlier_link", "existing_player", "existing_lead", "referrer_not_eligible"] as const;
export type ReferralRejection = typeof REFERRAL_REJECTIONS[number];

export const REFERRER_STATUSES = ["active", "completed"] as const;
export type ReferrerStatus = typeof REFERRER_STATUSES[number];
export const isReferrerStatus = (status: unknown): status is ReferrerStatus => (REFERRER_STATUSES as readonly unknown[]).includes(status);

/** An email or phone as the referral tables compare it, or null when there is none. */
export const referralEmail = (value: string | null | undefined) => value?.trim().toLowerCase() || null;
/** The digits with the country code first: "+44 (0)7700 900123" and "0044 7700 900123" are both 447700900123. `referralPhoneSql` is the same rule for a column. */
export const referralPhone = (value: string | null | undefined) => value?.replaceAll("(0)", "").replace(/\D/g, "").replace(/^0+/, "") || null;
export const referralPhoneSql = (column: string) => `ltrim(${["'(0)'", "' '", "'-'", "'('", "')'", "'.'", "'+'", "'/'", "char(160)"].reduce((sql, text) => `replace(${sql}, ${text}, '')`, `coalesce(${column}, '')`)}, '0')`;

/** True only when a date of birth proves the player is 18 or over and none says otherwise. An unknown age is not an adult: the link then shows to the guardian only. */
export function provenAdult(datesOfBirth: readonly (string | null | undefined)[], today: string): boolean {
  const ages = datesOfBirth.map(date => ageOn(date ?? "", today)).filter(age => age !== undefined);
  return ages.length > 0 && ages.every(age => age >= 18);
}
