/**
 * Partner CV without contact information (plan 0113). Pure rules shared by the server and the CV Review page: the redactor version, the R2 key shapes and the reasons an admin reads.
 * Bump REDACTOR_VERSION together with the Worker's (apps/cv-info-redact/src/contract.ts; a Worker test checks they are equal).
 */
export const REDACTOR_VERSION = 1;

export type ContactValueKind = "email" | "phone" | "address" | "postal" | "handle";
export type ContactValue = { kind: ContactValueKind; value: string };

/** Codes the Worker answers that are stored as `<stem>.failed`: the same file and values always give the same answer, so they are not retried. */
export const STORED_FAILURES = ["too_large", "no_text_layer", "invalid_pdf", "unsupported_pdf", "redaction_incomplete"] as const;
export type StoredFailure = typeof STORED_FAILURES[number];
export type PartnerFailure = StoredFailure | "rejected";

/** Why partners cannot see this CV, as the admin reads it after "Partners cannot see this CV: ". */
export const PARTNER_FAILURE_REASON: Record<PartnerFailure, string> = {
  no_text_layer: "the PDF has no selectable text",
  too_large: "the file is too large",
  invalid_pdf: "the PDF could not be read",
  unsupported_pdf: "the PDF could not be read",
  redaction_incomplete: "some contact details could not be removed",
  rejected: "an admin marked the partner copy as not clean",
};

/** Limits of Prepare partner copy: one JPEG per page, at most 2 MB each and 10 MB together; rendered at scale 2, capped to 2400 x 3400 px. */
export const PARTNER_PAGE_MAX_BYTES = 2 * 1024 * 1024;
export const PARTNER_TOTAL_MAX_BYTES = 10 * 1024 * 1024;
export const PARTNER_MAX_WIDTH = 2400;
export const PARTNER_MAX_HEIGHT = 3400;
export const PARTNER_JPEG_QUALITY = 0.85;
/** The render scale for a page of `width` x `height` pt: 2, or less so the image fits 2400 x 3400 px. */
export const partnerScale = (width: number, height: number) => Math.min(2, PARTNER_MAX_WIDTH / width, PARTNER_MAX_HEIGHT / height);

export const versionPart = (version: number) => String(version).padStart(4, "0");
export const stemPrefix = (contactId: string, version: number) => `cv-redacted/${contactId}/${versionPart(version)}-`;
export const partnerPrefix = (contactId: string, version: number) => `${stemPrefix(contactId, version)}partner-`;
/** Issue #742: names the newest partner copy an admin uploaded for this approval (its sha256 is the object's metadata). The copy itself is `<stem>.pdf`, as a redacted copy is. */
export const uploadedCopyKey = (contactId: string, version: number) => `${stemPrefix(contactId, version)}uploaded`;
const HEX16 = /^[0-9a-f]{16}$/, HEX64 = /^[0-9a-f]{64}$/;
export const isSha256 = (value: unknown): value is string => typeof value === "string" && HEX64.test(value);
/** A candidate stem of this contact and version: `cv-redacted/<contact>/<vvvv>-<16 hex>`. */
export const isStemOf = (stem: unknown, contactId: string, version: number): stem is string => typeof stem === "string" && stem.startsWith(stemPrefix(contactId, version)) && HEX16.test(stem.slice(stemPrefix(contactId, version).length));
/** A partner copy key of this contact and version: `cv-redacted/<contact>/<vvvv>-partner-<16 hex>.pdf`. */
export const isPartnerKeyOf = (key: unknown, contactId: string, version: number): key is string => {
  if (typeof key !== "string" || !key.startsWith(partnerPrefix(contactId, version)) || !key.endsWith(".pdf")) return false;
  return HEX16.test(key.slice(partnerPrefix(contactId, version).length, -4));
};

const URL_PREFIX = /^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|instagr\.am|tiktok\.com|facebook\.com|fb\.com|x\.com|twitter\.com|linkedin\.com\/in)\/+/i;
/** Values trimmed, empties dropped, handles without `@` or a social address in front. */
export function cleanValues(values: readonly ContactValue[]): ContactValue[] {
  const out: ContactValue[] = [];
  for (const { kind, value } of values) {
    let text = value.trim();
    if (kind === "handle") text = text.replace(URL_PREFIX, "").replace(/^@+/, "").replace(/[/?#].*$/, "").trim();
    if (text) out.push({ kind, value: text });
  }
  return out;
}

/** The values as hashed: lowercased, deduplicated and sorted by [kind, value]. */
export function hashedValues(values: readonly ContactValue[]): [ContactValueKind, string][] {
  const seen = new Map<string, [ContactValueKind, string]>();
  for (const { kind, value } of cleanValues(values)) { const pair: [ContactValueKind, string] = [kind, value.toLowerCase()]; seen.set(JSON.stringify(pair), pair); }
  return [...seen.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
}

export const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (data: ArrayBuffer | Uint8Array<ArrayBuffer> | string) => hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? new TextEncoder().encode(data) : data));

/** `cv-redacted/<contactId>/<vvvv>-<hash16>`; hash = SHA-256 of JSON [REDACTOR_VERSION, file_key, values]. */
export async function redactionStem(contactId: string, version: number, fileKey: string, values: readonly ContactValue[]) {
  const hash = await sha256Hex(JSON.stringify([REDACTOR_VERSION, fileKey, hashedValues(values)]));
  return `${stemPrefix(contactId, version)}${hash.slice(0, 16)}`;
}

/** What the CV Review page shows in the Partner copy section (plan 0113). */
export type PartnerSection = {
  /** The stored pointer's id (also when its stem was rejected): Confirm sends it as `expectedConfirmationId`. */
  pointerConfirmationId?: string;
  published?: { confirmationId: string; stem: string; key: string; sha256: string; by: string; at: string };
  candidate?: { stem: string; sha256?: string; state: "failed" | "ready" | "pending"; reason?: PartnerFailure; /** The hosted link shows the CV itself: a picture CV that staff attached alone (owner decision, 18 Dec 2026). */ shownAsIs?: boolean; prepared?: { key: string; sha256: string; reviewed: boolean } };
  /** The contact values could not be read: the candidate part is hidden. */
  valuesUnavailable?: boolean;
};

/** The published copy's line (plan 0113). */
export const publishedNotice = (published: NonNullable<PartnerSection["published"]>) => `Partners can see the copy confirmed by ${published.by} on ${new Date(published.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}.`;

export const SHOWN_AS_IS_NOTICE = "Clubs see this CV as it is at the hosted link: it is a picture, so contact details cannot be removed. If it shows any, upload your own partner copy.";
/** The candidate's line, or the unreadable-values line when nothing is published; null when there is nothing to say. */
export function candidateNotice(section: PartnerSection): { tone: "warning" | "neutral"; text: string } | null {
  const { published, candidate } = section;
  if (!candidate) return section.valuesUnavailable && !published ? { tone: "warning", text: "The partner copy could not be checked. Reload the page." } : null;
  if (candidate.shownAsIs && !published) return { tone: "warning", text: SHOWN_AS_IS_NOTICE };
  if (candidate.state === "failed") { const reason = PARTNER_FAILURE_REASON[candidate.reason ?? "invalid_pdf"]; return { tone: "warning", text: published ? `The new partner copy could not be made: ${reason}.` : `Partners cannot see this CV: ${reason}.` }; }
  if (candidate.state === "ready") return { tone: "warning", text: published ? "Check the new partner copy. Partners see the published copy until you confirm it." : "Check the partner copy before partners can see it." };
  return { tone: "neutral", text: "The partner copy is being made. Reload the page in a minute." };
}
