/** Plan 0113. Bump REDACTOR_VERSION whenever a fix changes what /redact removes: the portal keys stored copies by it, so a bump makes new candidates. The portal copy in apps/portal/src/lib/cv-redact.ts must be equal (a test checks it). */
export const REDACTOR_VERSION = 1;
/** Same as the portal's MAX_RECEIPT_BYTES (a test checks it). */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PAGES = 20;
/** /assemble: largest page image, total and per page sizes the portal accepts too. */
export const MAX_IMAGE_WIDTH = 2400;
export const MAX_IMAGE_HEIGHT = 3400;
export const MAX_PAGE_IMAGE_BYTES = 2 * 1024 * 1024;

export type ValueKind = "email" | "phone" | "address" | "postal" | "handle";
export type ContactValue = { kind: ValueKind; value: string };
export type ErrorCode = "too_large" | "no_text_layer" | "invalid_pdf" | "unsupported_pdf" | "redaction_incomplete" | "invalid_pages" | "invalid_request" | "failed";

/** A refusal: the Worker answers it as {"error": code} with its status. */
export class Refusal extends Error {
  constructor(readonly code: ErrorCode, readonly status: number) { super(code); }
}
