/**
 * Issue #279: the Privacy Policy and the player's data rights. This is the ONE module that holds the policy link and its version. The policy itself is published on
 * futxperform.com; every portal link and email footer points there. Pure: no React, no server APIs.
 */

/** The version stored with every consent (`privacy_consents.version`, `account_consents.version`). `draft` until FXP supplies the policy text; then set a dated version such as "privacy-1.0-2026-12-01". */
export const PRIVACY_VERSION = "draft";
/** FUTXPERFORM's published Privacy Policy. `/privacy` on the portal redirects here, for links in emails sent before it moved. */
export const PRIVACY_URL = "https://futxperform.com/pages/privacy-policy";
export const PRIVACY_TITLE = "Privacy Policy";
/**
 * Where a consent was given. `closer_tick`: the closer's Onboard Player tick ("The player (or guardian) has agreed"), given until issue #791 removed it; `pay_form_tick`: the payment link's receipt form;
 * `guardian`: the Settings guardian card of a player aged 16 or under, ticked to say the guardian agreed.
 */
export const CONSENT_KINDS = ["closer_tick", "pay_form_tick", "guardian"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** Issue #791: the tick on the set-password screen of a new player or parent (`account_consents.kind`; `privacy_consents` takes only the kinds above). */
export const SET_PASSWORD_CONSENT = "set_password_tick";
/** Who the tick speaks for: an adult player, the parent or guardian on the screen of a player under 18, or a parent on their own screen. The form sends back the one it showed. */
export const PRIVACY_TICKS = {
  player: { label: "I have read and agree to the Privacy Policy." },
  guardian: { label: "I am the player\u2019s parent or guardian. I have read and agree to the Privacy Policy for the player.", description: "For a player under 18, a parent or guardian must tick this box." },
  parent: { label: "I am the parent or guardian. I have read and agree to the Privacy Policy for each player under 18 linked to my account." },
} as const satisfies Record<string, { label: string; description?: string }>;
export type PrivacyTick = keyof typeof PRIVACY_TICKS;
/** The server's answer to a set-password request without the tick its link needs: `reason` tells it from a dead link. */
export const PRIVACY_TICK_REFUSED = { reason: "privacy_tick", error: "Reload this page, tick the Privacy Policy box, then set your password. Your link still works." } as const;
/** The answer for a parent's invite while no player is connected to it (staff removed the parent, or the player's login is disabled). A player connected again may come with a newer link. */
export const PARENT_NOT_CONNECTED = { reason: "parent_not_connected", error: "This link is not connected to a player yet. Ask the FUTXPERFORM team to connect it, then use the newest link we sent you." } as const;
/** What a set-password page shows for its link: the tick it needs, or that no player is connected to a parent's invite. */
export type LinkTick = PrivacyTick | "not_connected";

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
  setPasswordTickMissing: "Tick the box to agree to the Privacy Policy.",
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
