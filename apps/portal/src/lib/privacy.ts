/**
 * Issue #279: the Privacy Policy and the player's data rights. This is the ONE module that holds the policy text, its version and the privacy contact, so FXP's text can be
 * swapped in here without code changes anywhere else. Until FXP supplies the text the version is `draft` and the page shows a clearly marked placeholder: the section
 * headings are neutral and no legal wording is invented. Pure: no React, no server APIs.
 */

/** The version stored with every consent (`privacy_consents.version`). `draft` until FXP supplies the policy text; then set a dated version such as "privacy-1.0-2026-12-01". */
export const PRIVACY_VERSION = "draft";
/** True while the text below is the placeholder. The page shows the draft banner while this is true. */
export const PRIVACY_IS_DRAFT = true;
export const PRIVACY_PATH = "/privacy";
export const PRIVACY_TITLE = "Privacy Policy";
export const PRIVACY_DRAFT_HEADING = "Draft — to be replaced with FXP's privacy policy";
export const PRIVACY_DRAFT_NOTE = "FUTXPERFORM has not published its privacy policy yet. This page is a placeholder and will be replaced with the final text.";

/**
 * The privacy contact (for example a DPO or privacy email). `null` until FXP confirms one: the page then falls back to the first email in the SUPPORT_CONTACT setting,
 * and with neither it says the contact is to be confirmed.
 */
export const PRIVACY_CONTACT_EMAIL: string | null = null;
export const PRIVACY_CONTACT_PENDING = "Contact details to be confirmed.";

/** The policy sections. Placeholder: neutral headings only, each body says the text is still to come. Replace the array with FXP's sections. */
export const PRIVACY_POLICY: readonly { title: string; body: string }[] = [
  "Who we are",
  "What information we collect",
  "How we use your information",
  "Who we share it with",
  "How long we keep it",
  "Your rights",
  "Contact",
].map(title => ({ title, body: "Text to be supplied by FUTXPERFORM." }));

/** The first email address in a plain-text contact setting (SUPPORT_CONTACT), or null. */
export const firstEmail = (text: string | null | undefined) => /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(text ?? "")?.[0] ?? null;
/** The privacy contact shown on the page: this module's email, else the first email of SUPPORT_CONTACT, else null (the page says "to be confirmed"). */
export const privacyContact = (supportContact: string | null | undefined) => PRIVACY_CONTACT_EMAIL ?? firstEmail(supportContact);

/**
 * Where a consent was given. `closer_tick`: the closer's Onboard Player tick ("The player (or guardian) has agreed"); `pay_form_tick`: the payment link's receipt form;
 * `guardian`: the Settings guardian card of a player aged 16 or under, ticked to say the guardian agreed.
 */
export const CONSENT_KINDS = ["closer_tick", "pay_form_tick", "guardian"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** The player Settings card and the admin requests page. */
export const PRIVACY_COPY = {
  settingsTitle: "Your data",
  settingsLine: "Read how FUTXPERFORM uses your data, download a copy of it, or ask us to delete your account.",
  policyLink: "Read the Privacy Policy",
  download: "Download my data",
  downloadHelp: "A JSON file with your profile, CV answers, payments, events and a list of your files.",
  deleteButton: "Ask to delete my account",
  deleteConfirmTitle: "Ask to delete your account?",
  deleteConfirmBody: "The FUTXPERFORM team will review your request and remove your personal data. Payment records and invoices are kept where the law requires it. You can keep using the portal until the team acts.",
  deleteConfirm: "Send request",
  deleteSent: "Deletion request sent",
  deleteSentLine: (date: string) => `You asked on ${date}. The FUTXPERFORM team will contact you.`,
  deleteFailed: "The request could not be sent. Try again.",
  tooMany: "Too many downloads. Try again in an hour.",
  guardianTick: "My parent or guardian has read and agreed to the Privacy Policy.",
  guardianTickMissing: "Confirm your parent or guardian agreed to the Privacy Policy.",
  paymentLine: "How we use your data:",
} as const;

/** Exports allowed per player per hour (the bucket in `auth_rate_limits`). */
export const EXPORT_RATE_LIMIT = 5;
export const EXPORT_FORMAT = "futxperform-data-export-1";

export const DELETION_STATUSES = ["open", "anonymised"] as const;
export type DeletionStatus = (typeof DELETION_STATUSES)[number];
export const DELETION_STATUS_LABEL: Record<DeletionStatus, string> = { open: "Open", anonymised: "Anonymised" };
/** The name an anonymised account keeps (the row stays so ledger, invoices and audit rows still point at it). */
export const ANONYMISED_NAME = "Deleted player";
export const anonymisedEmail = (accountId: string) => `deleted-${accountId}@deleted.invalid`;

/** Answer keys never exported: notes the closer typed for the team, not the player's data. */
export const STAFF_ANSWER_KEYS: readonly string[] = ["paymentNotes"];
/** The registration answers without staff-only keys. */
export function playerAnswers(answersJson: string | null | undefined): Record<string, unknown> {
  let answers: unknown;
  try { answers = JSON.parse(answersJson ?? "{}"); } catch { return {}; }
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return {};
  return Object.fromEntries(Object.entries(answers as Record<string, unknown>).filter(([key]) => !STAFF_ANSWER_KEYS.includes(key)));
}

/** The receipt names of a registration's `files_json` (names only: keys stay private). */
export function receiptNames(filesJson: string | null | undefined): string[] {
  try {
    const files = JSON.parse(filesJson ?? "[]") as unknown;
    return Array.isArray(files) ? files.map(file => (file && typeof file === "object" && typeof (file as { name?: unknown }).name === "string" ? (file as { name: string }).name : "")).filter(Boolean) : [];
  } catch { return []; }
}

/** The download's file name: the date only, never the player's name. */
export const exportFileName = (at: string) => `futxperform-my-data-${at.slice(0, 10)}.json`;
