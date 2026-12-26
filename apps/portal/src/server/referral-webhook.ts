import { Data, Effect } from "effect";
import { z } from "zod";
import { REFERRAL_FIELD_KEY, referralCode, referralFormId, referralPhone } from "@/lib/referral";
import { customValue } from "@/lib/players";
import type { GhlContact } from "@/lib/players";
import { UnauthorizedError, UpstreamError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { GhlError, getContactSubmissions, getLeadContact } from "./ghl";
import type { FormSubmission, GhlConfig } from "./ghl";
import { readCapped, withinRateLimit } from "./onboarding";
import { CONTACT_ID } from "./own-contact";
import { sameSecret } from "./player-sync";
import { applicationRecorded, recordReferredApplication } from "./referrals";
import type { ReferredApplication } from "./referrals";

/**
 * Issue #795: POST /api/webhooks/ghl/referral-application `{ "contact_id": "..." }`, sent by a GHL workflow for each application. The shared secret in `x-fxp-referral-secret` is
 * the only gate, checked before the body is read. Without REFERRAL_WEBHOOK_SECRET and REFERRAL_FORM_URL the route refuses everything (503) and records nothing.
 * The body is only a notice. What the friend submitted and when comes from GHL's own list of form submissions (read only), because the contact holds only the last link used. Every
 * notice reads that list and records each submission that is new, oldest first, so a late or repeated notice records the same as a prompt one.
 * The answer never says who referred the friend or whether it counted: people without admin access can read GHL's workflow log.
 */
export const REFERRAL_SECRET_HEADER = "x-fxp-referral-secret";
/** GHL allows 100 requests in 10 seconds for everything the portal does. A notice needs 3 (contact, fields, one page of submissions), 12 at the page cap. */
const NOTICES = 5, WINDOW_SECONDS = 10;
/** How long after the submission a notice can be sent again, and the shortest typed number that can be matched to the contact's. */
const RESEND_DAYS = 30, MIN_NATIONAL = 6, MAX_BODY = 16 * 1024, DAY_MS = 86_400_000;
const noticeSchema = z.object({ contact_id: z.string().trim().regex(CONTACT_ID) });

type Deps = { secret: string | undefined; form: string; config: () => Promise<GhlConfig>; database: () => Promise<D1Database>; now?: () => number };
type LeadContact = GhlContact & { dateAdded?: string; locationId?: string };
class Busy extends Data.TaggedError("Busy")<{ readonly message: string }> {}

const answer = (status: "recorded" | "ignored") => Response.json({ status }, { headers: { "cache-control": "no-store" } });
const unavailable = (status: 502 | 503, message: string) => new UpstreamError({ service: "ghl", status, message });
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const text = (value: unknown) => typeof value === "string" && value.trim() ? value : null;

/** The submitted phone. One typed without its country takes it from the contact, where GHL completes it, but only when the contact still has that same number. */
function submittedPhone(typed: string | null, contact: LeadContact): string | null {
  const national = referralPhone(typed), known = referralPhone(text(contact.phone));
  return national && known && national.length >= MIN_NATIONAL && !/^\s*(\+|00)/.test(typed!) && known.endsWith(national) ? known : national;
}
/** The submission as an application, or null when it cannot be one: no ID or time, or neither an email nor a phone. */
function applicationOf({ id, createdAt, email, others }: FormSubmission, code: string, contact: LeadContact): ReferredApplication | null {
  const submitted = Date.parse(createdAt ?? ""), who = { email: text(others?.email) ?? text(email), phone: submittedPhone(text(others?.phone), contact) };
  return text(id) && !Number.isNaN(submitted) && (who.email || who.phone) ? { id: id!, contactId: contact.id, code, ...who, submittedAt: new Date(submitted).toISOString(), addedAt: contact.dateAdded ?? "" } : null;
}

export function referralApplicationWebhook(request: Request, deps: Deps): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    const { secret } = deps, formId = referralFormId(deps.form), now = (deps.now ?? Date.now)();
    if (!secret || !formId) return yield* Effect.fail(new UpstreamError({ service: "referrals", status: 503, message: "Referral applications are not set up." }));
    const given = request.headers.get(REFERRAL_SECRET_HEADER);
    if (!given || !(yield* Effect.promise(() => sameSecret(given, secret)))) return yield* Effect.fail(new UnauthorizedError({ message: "Unauthorized." }));

    const invalid = new ValidationError({ message: 'Send { "contact_id": "..." }.' });
    const body = yield* Effect.tryPromise({ try: async () => { const bytes = await readCapped(request, MAX_BODY); if (!bytes) throw invalid; return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }, catch: () => invalid });
    const contactId = (yield* parseWithZod(noticeSchema, body)).contact_id;

    const database = yield* Effect.promise(deps.database);
    if (!(yield* Effect.promise(() => withinRateLimit(database, "ghl", now, `referral-application:${Math.floor(now / 1000 / WINDOW_SECONDS)}`, NOTICES)))) return yield* Effect.fail(new Busy({ message: "Too many notices at once. Send it again in a minute." }));

    const read = <T>(work: () => Promise<T>) => Effect.tryPromise({ try: work, catch: error => {
      if (error instanceof GhlError && error.upstream === 429) return new Busy({ message: "GHL's own rate limit was reached. Send it again in a minute." });
      return error instanceof GhlError && error.status === 503 ? unavailable(503, error.message) : unavailable(502, "The application could not be read from GHL. Send it again.");
    } });
    const config = { ...yield* read(deps.config), once: true }, found = yield* read(() => getLeadContact(config, contactId));
    const contact = found?.contact as LeadContact | undefined;
    if (!found || !contact || contact.locationId !== config.locationId) return answer("ignored");
    const field = found.fields.find(item => item.fieldKey === REFERRAL_FIELD_KEY);
    if (!field) return yield* Effect.fail(unavailable(503, `The GHL field ${REFERRAL_FIELD_KEY} does not exist.`));

    const since = now - RESEND_DAYS * DAY_MS;
    const submissions = yield* read(() => getContactSubmissions(config, { contactId, formId, from: day(since), to: day(now + DAY_MS) }));
    const coded = submissions.map(submission => ({ submission, code: referralCode(submission.others?.[field.id])! })).filter(({ submission, code }) => code && !(Date.parse(submission.createdAt ?? "") < since));
    if (coded.length && Number.isNaN(Date.parse(contact.dateAdded ?? ""))) return yield* Effect.fail(unavailable(503, "GHL gave no creation date for this contact. Send it again."));
    const applications = coded.map(({ submission, code }) => applicationOf(submission, code, contact)), readable = applications.filter(application => application !== null);
    for (const application of readable.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))) yield* Effect.promise(() => recordReferredApplication(database, application));

    if (readable.length < coded.length) return yield* Effect.fail(unavailable(503, "A form submission of this contact with a referral code has no readable ID, time, email or phone."));
    // The contact has a code that no submission shows: GHL does not list it yet, or the notice is too old. Its time is unknown, so it is not guessed.
    const current = referralCode(customValue(contact, [field]));
    if (current && !coded.some(({ code }) => code === current) && !(yield* Effect.promise(() => applicationRecorded(database, contactId, current))))
      return yield* Effect.fail(unavailable(503, `GHL lists no form submission with this code in the last ${RESEND_DAYS} days. Send it again.`));
    return answer(readable.length ? "recorded" : "ignored");
  }).pipe(Effect.catchTag("Busy", ({ message }) => Effect.succeed(Response.json({ error: message }, { status: 429, headers: { "cache-control": "no-store", "retry-after": "60" } })))), { event: "referral_application_failed" });
}
