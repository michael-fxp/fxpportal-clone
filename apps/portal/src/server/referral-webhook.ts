import { Effect } from "effect";
import { z } from "zod";
import { REFERRAL_FIELD_KEY, REFERRAL_PARAM, referralCode } from "@/lib/referral";
import { customValue } from "@/lib/players";
import type { GhlContact, GhlField } from "@/lib/players";
import { UnauthorizedError, UpstreamError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { getContactSubmissions, getLeadContact } from "./ghl";
import type { FormSubmission, GhlConfig } from "./ghl";
import { readCapped, withinRateLimit } from "./onboarding";
import { CONTACT_ID } from "./own-contact";
import { sameSecret } from "./player-sync";
import { applicationRecorded, recordReferredApplication } from "./referrals";
import type { ReferredApplication } from "./referrals";

/**
 * Issue #795: POST /api/webhooks/ghl/referral-application `{ "contact_id": "...", "referral_code": "..." }`, sent by a GHL workflow ("Form submitted", then Custom Webhook) for each
 * application. No session and no Origin: the shared secret in `x-fxp-referral-secret` is the only gate, checked before the body is read. Without REFERRAL_WEBHOOK_SECRET and
 * REFERRAL_FORM_URL the route refuses everything (503) and records nothing.
 * The body is only a notice. What the friend submitted and when comes from GHL's own form submissions (read only): the contact holds only the last link used, and GHL documents no
 * workflow value for the time of a submission. So a late, repeated or reordered notice records the same as a prompt one. The body's code only spares GHL a repeated notice.
 * The answer never says who referred the friend or whether it counted: people without admin access can read GHL's workflow log.
 */
export const REFERRAL_SECRET_HEADER = "x-fxp-referral-secret";
export const REFERRAL_NOTICES_PER_HOUR = 600;
/** How long after the submission a notice can be sent again. */
export const REFERRAL_RESEND_DAYS = 30;
const MAX_BODY = 16 * 1024, DAY_MS = 86_400_000;
const noticeSchema = z.object({ contact_id: z.string().trim().regex(CONTACT_ID), [REFERRAL_PARAM]: z.string() });

type Deps = { secret: string | undefined; form: string; config: () => Promise<GhlConfig>; database: () => Promise<D1Database>; now?: () => number };
type LeadContact = GhlContact & { dateAdded?: string; locationId?: string };

const answer = (status: "recorded" | "ignored") => Response.json({ status }, { headers: { "cache-control": "no-store" } });
const unavailable = (status: 502 | 503, message: string) => new UpstreamError({ service: "ghl", status, message });
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The first submission of each code, oldest first. The email and phone are the submitted ones; a phone typed without its country is taken from the contact, where GHL completes it. */
function applicationsOf(contact: LeadContact, field: GhlField, submissions: readonly FormSubmission[]): ReferredApplication[] {
  const byCode = new Map<string, ReferredApplication>();
  for (const { createdAt, email, others } of [...submissions].sort((a, b) => Date.parse(a.createdAt ?? "") - Date.parse(b.createdAt ?? ""))) {
    const code = referralCode(others?.[field.id]), submitted = Date.parse(createdAt ?? ""), phone = others?.phone;
    if (!code || byCode.has(code) || Number.isNaN(submitted)) continue;
    byCode.set(code, { contactId: contact.id, code, submittedAt: new Date(submitted).toISOString(), addedAt: contact.dateAdded,
      email: email?.trim() || contact.email || null, phone: typeof phone === "string" && /^\s*(\+|00)/.test(phone) ? phone : contact.phone || null });
  }
  return [...byCode.values()];
}

export function referralApplicationWebhook(request: Request, deps: Deps): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    const { secret } = deps, now = (deps.now ?? Date.now)();
    if (!secret || !deps.form) return yield* Effect.fail(new UpstreamError({ service: "referrals", status: 503, message: "Referral applications are not set up." }));
    const given = request.headers.get(REFERRAL_SECRET_HEADER);
    if (!given || !(yield* Effect.promise(() => sameSecret(given, secret)))) return yield* Effect.fail(new UnauthorizedError({ message: "Unauthorized." }));

    const invalid = new ValidationError({ message: `Send { "contact_id": "...", "${REFERRAL_PARAM}": "..." }.` });
    const body = yield* Effect.tryPromise({ try: async () => { const bytes = await readCapped(request, MAX_BODY); if (!bytes) throw invalid; return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }, catch: () => invalid });
    const notice = yield* parseWithZod(noticeSchema, body), contactId = notice.contact_id, noticed = referralCode(notice[REFERRAL_PARAM]);

    const database = yield* Effect.promise(deps.database);
    if (noticed && (yield* Effect.promise(() => applicationRecorded(database, contactId, noticed)))) return answer("recorded");
    if (!(yield* Effect.promise(() => withinRateLimit(database, "ghl", now, "referral-application", REFERRAL_NOTICES_PER_HOUR))))
      return Response.json({ error: "Too many notices. Send it again in an hour." }, { status: 429, headers: { "cache-control": "no-store", "retry-after": "3600" } });

    const read = <T>(work: () => Promise<T>) => Effect.tryPromise({ try: work, catch: () => unavailable(502, "The application could not be read from GHL. Send it again.") });
    const config = yield* read(deps.config), found = yield* read(() => getLeadContact(config, contactId));
    // GHL's `dateAdded` and `locationId` are always in its answer (Get Contact, API 2021-07-28).
    const contact = found?.contact as LeadContact | undefined;
    if (!found || !contact || contact.locationId !== config.locationId) return answer("ignored");
    const field = found.fields.find(item => item.fieldKey === REFERRAL_FIELD_KEY);
    // Without the hidden field no code can ever arrive: a set-up fault, so it fails in the workflow log instead of being ignored in silence.
    if (!field) return yield* Effect.fail(unavailable(503, `The GHL field ${REFERRAL_FIELD_KEY} does not exist.`));

    const applications = applicationsOf(contact, field, yield* read(() => getContactSubmissions(config, contactId, day(now - REFERRAL_RESEND_DAYS * DAY_MS), day(now + DAY_MS))));
    const recordable = applications.filter(application => application.email || application.phone);
    for (const application of recordable) yield* Effect.promise(() => recordReferredApplication(database, application));
    // The contact has a code that no submission shows: GHL does not list it yet, or the notice is too old. Its time is unknown, so it is not guessed.
    const expected = noticed ?? referralCode(customValue(contact, [field]));
    if (expected && !applications.some(application => application.code === expected))
      return yield* Effect.fail(unavailable(503, `GHL lists no form submission with this code in the last ${REFERRAL_RESEND_DAYS} days. Send it again.`));
    return answer(recordable.length ? "recorded" : "ignored");
  }), { event: "referral_application_failed" });
}
