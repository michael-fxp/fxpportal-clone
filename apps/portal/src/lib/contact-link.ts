/**
 * Issue #355: the new-flow contact link (`server/payment-flow-contact.ts`, `linkContact`) when GHL refuses it. Shared by the server (events, the reviewer notice) and the
 * Approvals record (the notice at the top), so the reason reads the same everywhere. No personal data: a reason code and GHL's HTTP status only.
 */

/** A failed link with the same 4xx reason stops the retries after this many tries. */
export const CONTACT_LINK_MAX_TRIES = 5;
/** After a 4xx refusal, at most one try per submission in this time, whoever calls the link (the contacts job, setup, a WhatsApp request). */
export const CONTACT_LINK_RETRY_MS = 3_600_000;

/** The duplicate-phone reason, as the reviewers read it. */
export const PHONE_ELSEWHERE = "WhatsApp number is on another GHL contact";

/** The reason of a failed link in words: the duplicate phone, "GHL error <status>", or "GHL could not be reached" (a timeout or a network failure, no status). */
export const contactLinkReasonText = (reason: string, status: number) => reason === "duplicate_phone" ? PHONE_ELSEWHERE : status > 0 ? `GHL error ${status}` : "GHL could not be reached";

/**
 * True for a failure that counts toward the stop and waits an hour before the next try: a 4xx from GHL other than 429 (the same write would be refused again). A 5xx, a 429 or a
 * timeout is an outage: retried on the next run as before, without a limit, and never counted.
 */
export const countsTowardStop = (status: number) => status >= 400 && status < 500 && status !== 429;
/** `countsTowardStop` in SQL, on a `plan_events` row (`alias`) of kind `contact_link_failed`. */
export const countedFailureSql = (alias: string) => `CAST(json_extract(${alias}.detail_json, '$.status') AS INTEGER) BETWEEN 400 AND 499 AND CAST(json_extract(${alias}.detail_json, '$.status') AS INTEGER) != 429`;

/** The events that start the count again: a reviewer's Retry setup emails or Retry welcome. */
export const CONTACT_LINK_RESET_KINDS = ["activation_retried", "welcome_retried"] as const;

type Event = { at: string; kind: string; detail: Record<string, unknown> };
export type ContactLinkNotice = { tone: "error" | "warning" | "neutral"; title: string; body: string };

/**
 * The notice on the Approvals record (issue #355, criterion 6). Linked without the phone: WhatsApp is skipped, emails go. Not linked after a stop: the reason and what it blocks.
 * Not linked with failures still being retried: the last reason and the try count. Else null.
 */
export function contactLinkNotice(events: readonly Event[], linked: boolean): ContactLinkNotice | null {
  if (linked) {
    const link = events.filter(event => event.kind === "contact_linked").at(-1);
    return link?.detail.phoneOnOtherContact === true
      ? { tone: "neutral", title: "WhatsApp not sent to this player", body: `${PHONE_ELSEWHERE} (for example a parent or an agent), so the player's contact was linked without it. The portal skips the player's WhatsApp messages; the emails still go.` }
      : null;
  }
  const resetAt = events.filter(event => (CONTACT_LINK_RESET_KINDS as readonly string[]).includes(event.kind)).at(-1)?.at ?? "";
  const since = events.filter(event => event.at > resetAt);
  const stopped = since.filter(event => event.kind === "contact_link_stopped").at(-1);
  const reason = (event: Event) => contactLinkReasonText(String(event.detail.reason ?? ""), Number(event.detail.status) || 0);
  if (stopped) return { tone: "error", title: "GHL contact not linked", body: `${reason(stopped)}. The portal stopped trying after ${CONTACT_LINK_MAX_TRIES} tries, so the player cannot open CV and Video. Fix the contact in GHL, then use Retry setup emails or Retry welcome when shown.` };
  const failed = since.filter(event => event.kind === "contact_link_failed").at(-1);
  return failed ? { tone: "warning", title: "GHL contact not linked yet", body: `${reason(failed)}. The portal tries again on its own (an hour after a GHL refusal); until then the player cannot open CV and Video.` } : null;
}
