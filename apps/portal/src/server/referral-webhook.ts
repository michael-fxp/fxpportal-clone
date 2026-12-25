import { Effect } from "effect";
import { z } from "zod";
import { REFERRAL_FIELD_KEY, referralCode } from "@/lib/referral";
import { customValue } from "@/lib/players";
import type { GhlContact } from "@/lib/players";
import { UnauthorizedError, UpstreamError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { getLeadContact } from "./ghl";
import type { GhlConfig } from "./ghl";
import { CONTACT_ID } from "./own-contact";
import { sameSecret } from "./player-sync";
import { recordReferredApplication } from "./referrals";

/**
 * Issue #795: POST /api/webhooks/ghl/referral-application `{ "contact_id": "<GHL contact>" }`, sent by a GHL workflow ("Form submitted", then Custom Webhook) for each application.
 * No session and no Origin: the shared secret in `x-fxp-referral-secret` is the only gate, checked before the body is read. With no REFERRAL_WEBHOOK_SECRET the route refuses
 * everything (503) and records nothing.
 * The body is only a notice. The code, email, phone and the day the contact was added are read back from GHL (read only), so a body cannot invent an application.
 * The answer never says who referred the friend or whether it counted: people without admin access can read GHL's workflow log.
 */
export const REFERRAL_SECRET_HEADER = "x-fxp-referral-secret";
const MAX_BODY = 16 * 1024;
const noticeSchema = z.object({ contact_id: z.string().trim().regex(CONTACT_ID) });

type Deps = { secret: string | undefined; config: () => Promise<GhlConfig>; database: () => Promise<D1Database>; now?: () => number };

const answer = (status: "recorded" | "ignored") => Response.json({ status }, { headers: { "cache-control": "no-store" } });
const unavailable = (status: 502 | 503, message: string) => new UpstreamError({ service: "ghl", status, message });

export function referralApplicationWebhook(request: Request, deps: Deps): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    const { secret } = deps;
    if (!secret) return yield* Effect.fail(new UpstreamError({ service: "referrals", status: 503, message: "Referral applications are not set up." }));
    const given = request.headers.get(REFERRAL_SECRET_HEADER);
    if (!given || !(yield* Effect.promise(() => sameSecret(given, secret)))) return yield* Effect.fail(new UnauthorizedError({ message: "Unauthorized." }));

    const invalid = new ValidationError({ message: "Send { \"contact_id\": \"...\" }." });
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return yield* Effect.fail(invalid);
    const body = yield* Effect.tryPromise({ try: async () => { const raw = await request.text(); if (raw.length > MAX_BODY) throw invalid; return JSON.parse(raw) as unknown; }, catch: () => invalid });
    const { contact_id: contactId } = yield* parseWithZod(noticeSchema, body);

    const { config, found } = yield* Effect.tryPromise({
      try: async () => { const config = await deps.config(); return { config, found: await getLeadContact(config, contactId) }; },
      catch: () => unavailable(502, "The application could not be read from GHL. Send it again."),
    });
    // GHL's `dateAdded` and `locationId` are always in its answer (Get Contact, API 2021-07-28).
    const contact = found?.contact as (GhlContact & { dateAdded?: string; locationId?: string }) | undefined;
    if (!found || !contact || contact.locationId !== config.locationId) return answer("ignored");
    const field = found.fields.find(item => item.fieldKey === REFERRAL_FIELD_KEY);
    // Without the hidden field no code can ever arrive: a set-up fault, so it fails in the workflow log instead of being ignored in silence.
    if (!field) return yield* Effect.fail(unavailable(503, `The GHL field ${REFERRAL_FIELD_KEY} does not exist.`));
    const code = referralCode(customValue(contact, [field]));
    if (!code || (!contact.email?.trim() && !contact.phone?.trim())) return answer("ignored");

    yield* Effect.promise(async () => recordReferredApplication(await deps.database(), { contactId: contact.id, code, email: contact.email ?? null, phone: contact.phone ?? null, addedAt: contact.dateAdded }, (deps.now ?? Date.now)()));
    return answer("recorded");
  }), { event: "referral_application_failed" });
}
