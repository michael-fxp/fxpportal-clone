import { emailOk } from "@/lib/onboarding";
import { canOnboard } from "@/lib/hubs";
import { GhlError, getLeadContact, getPlayerContact, searchContactsByEmail, searchContactsByPhone, searchPlayersByEmail } from "./ghl";
import { LEAD_ID, leadPrefill, phoneQuery } from "@/lib/registration";
import { leadApplication } from "@/lib/lead-application";
import { invalidSlots, missingSources, prefillLogLines } from "@/lib/prefill-sources";
import { playingLevelOf } from "@/lib/intake-fields";
import { choicesFor } from "./case-studies";
import { activeKeys } from "@/lib/line-library";
import { listLines } from "./line-library";
import { countryRegions } from "./journey-admin";
import { todayIn } from "@/lib/payment-plan";
import { ROUTES } from "@/lib/letter-fields";
import type { ContactMatchSummary, GhlConfig } from "./ghl";
import { withinRateLimit } from "./onboarding";
import { isAppOrigin } from "./security";
import type { OnboardingActor } from "./onboarding";

/**
 * Contact lookup for the onboarding form (plan 0027): GET /api/onboarding/contacts?email=. Read-only: it answers with the id, email, first and last name
 * of at most five player contacts, nothing else. Checks, in order, as the submit route does: same origin (403), an active session (401), an admin or closer
 * who has finished the first password change (403), a valid email (400, so a partial address never reaches GHL), then a cache of 60 seconds per account and
 * email, and a rate limit of its own (120 an hour per account). A GHL failure answers a generic 502; the form then shows no matches.
 */
export const LOOKUP_RATE_LIMIT = 120, LOOKUP_CACHE_MS = 60_000, LOOKUP_MATCHES = 5, LOOKUP_CACHE_MAX = 500;

export type ContactLookupDeps = {
  database: D1Database;
  /** The signed-in account for this request, or null without a valid session. */
  session: (request: Request) => Promise<OnboardingActor | null>;
  /** GHL settings; throws a GhlError when GHL is not configured. */
  ghl: () => Promise<GhlConfig>;
  now?: () => number;
  /** Issue #334: the business time zone (BUSINESS_TIME_ZONE), for the lead's call day; Asia/Manila when unset, as on the onboarding page. */
  zone?: string;
};

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const denied = (status: number, error: string) => json({ error }, status);
const fail = (stage: string, status: number) => console.error(JSON.stringify({ event: "contact_lookup_failed", stage, status }));

/** Results by account and email. Process-local, so it only saves repeat calls; it is never the source of truth. */
const cache = new Map<string, { at: number; matches: ContactMatchSummary[] }>();
export function resetContactLookupCache() { cache.clear(); }

/**
 * Same origin for a GET from the form: the browser's Sec-Fetch-Site must say same-origin when it sends one, and an Origin header, when present, must be
 * this origin or the origin of APP_URL (the proxy domain in production). Cross-site and same-site requests are refused.
 */
export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin || isAppOrigin(origin);
}

export async function handleContactLookup(request: Request, deps: ContactLookupDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  if (!sameOrigin(request)) return denied(403, "Forbidden.");
  // Failed checks answer before GHL is called: nothing about a player leaves the server for an unknown caller.
  let actor: OnboardingActor | null;
  try { actor = await deps.session(request); } catch { fail("session", 500); return denied(500, "The contacts could not be searched. Try again."); }
  if (!actor || actor.status !== "active") return denied(401, "Sign in required.");
  if (!canOnboard(actor.role) || actor.mustChangePassword) return denied(403, "Only admins and closers can onboard players.");
  const email = (new URL(request.url).searchParams.get("email") ?? "").trim().toLowerCase();
  if (!emailOk(email)) return denied(400, "Enter a valid email address.");

  const key = `${actor.id}\n${email}`, cached = cache.get(key);
  if (cached && now() - cached.at < LOOKUP_CACHE_MS) return json({ matches: cached.matches }, 200);
  try {
    if (!(await withinRateLimit(deps.database, actor.id, now(), "onboarding-lookup", LOOKUP_RATE_LIMIT))) return json({ error: "Too many lookups. Try again later." }, 429, { "retry-after": "3600" });
  } catch { fail("rate_limit", 500); return denied(500, "The contacts could not be searched. Try again."); }

  let matches: ContactMatchSummary[];
  try { matches = await searchContactsByEmail(await deps.ghl(), email, LOOKUP_MATCHES); }
  catch (error) {
    fail(error instanceof GhlError ? "ghl" : "lookup", 502);
    return denied(502, "The contacts could not be searched. Try again.");
  }
  if (cache.size >= LOOKUP_CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: now(), matches });
  return json({ matches }, 200);
}

/** The checks every setup lookup shares (same origin, an active admin or closer past the first password change), as `handleContactLookup` does. A Response when refused. */
async function setupActor(request: Request, deps: Pick<ContactLookupDeps, "session">, failure: string): Promise<OnboardingActor | Response> {
  if (!sameOrigin(request)) return denied(403, "Forbidden.");
  let actor: OnboardingActor | null;
  try { actor = await deps.session(request); } catch { fail("session", 500); return denied(500, failure); }
  if (!actor || actor.status !== "active") return denied(401, "Sign in required.");
  if (!canOnboard(actor.role) || actor.mustChangePassword) return denied(403, "Only admins and closers can onboard players.");
  return actor;
}

export const LEVEL_RATE_LIMIT = 120;
/**
 * Issue #152, row 7: GET /api/onboarding/playing-level?email= answers `{ level }`, the GHL "Application Playing Level" of the one player contact with exactly this email, else "".
 * Read only. The same checks as the contact lookup (origin, admin or closer with a changed password, valid email, a rate limit per account). Setup grants closers this one field,
 * never the Application collection. Two or more matches, no match, an empty value or a GHL error all answer "" (the closer enters the level).
 */
export async function handlePlayingLevelLookup(request: Request, deps: ContactLookupDeps): Promise<Response> {
  const now = deps.now ?? Date.now, failure = "The level could not be looked up. Enter it.";
  const actor = await setupActor(request, deps, failure);
  if (actor instanceof Response) return actor;
  const email = (new URL(request.url).searchParams.get("email") ?? "").trim().toLowerCase();
  if (!emailOk(email)) return denied(400, "Enter a valid email address.");
  try {
    if (!(await withinRateLimit(deps.database, actor.id, now(), "onboarding-level", LEVEL_RATE_LIMIT))) return json({ error: "Too many lookups. Try again later." }, 429, { "retry-after": "3600" });
  } catch { fail("rate_limit", 500); return denied(500, failure); }
  try {
    const config = await deps.ghl(), matches = await searchPlayersByEmail(config, email);
    if (matches.length !== 1) return json({ level: "" }, 200);
    const found = await getPlayerContact(config, matches[0].id);
    return json({ level: found ? playingLevelOf(found.contact) : "" }, 200);
  } catch (error) { fail(error instanceof GhlError ? "ghl_level" : "level", 200); return json({ level: "" }, 200); }
}

/** Issue #152, rows 17 and 18: GET /api/onboarding/case-studies?route=&package= answers the allowed case study choices and the preselected one (`none` when only "no case study"). */
export async function handleCaseStudyChoices(request: Request, deps: Pick<ContactLookupDeps, "database" | "session">): Promise<Response> {
  const failure = "The case studies could not be loaded. Try again.";
  const actor = await setupActor(request, deps, failure);
  if (actor instanceof Response) return actor;
  const params = new URL(request.url).searchParams, route = params.get("route") ?? "", pkg = params.get("package") ?? "";
  if (!ROUTES.some(item => item.value === route) || !["one_window", "two_window"].includes(pkg)) return denied(400, "Choose the package and the route.");
  try { return json(await choicesFor(deps.database, route, pkg), 200); } catch { fail("case_studies", 500); return denied(500, failure); }
}

export const LEAD_RATE_LIMIT = 240;
/**
 * Issue #173 (5.1): GET /api/onboarding/contacts/phone?q= answers `{ matches }` (id, email, first and last name, at most five) for a WhatsApp number typed in the lead search.
 * Names and emails are searched by the search engine (contacts/suggest). The same checks as the other setup lookups; 400 for text that is not a phone number; a GHL failure 502.
 */
export async function handleLeadPhoneSearch(request: Request, deps: ContactLookupDeps): Promise<Response> {
  const now = deps.now ?? Date.now, failure = "The contacts could not be searched. Try again.";
  const actor = await setupActor(request, deps, failure);
  if (actor instanceof Response) return actor;
  const phone = phoneQuery(new URL(request.url).searchParams.get("q") ?? "");
  if (!phone) return denied(400, "Enter a WhatsApp number of 6 to 15 digits.");
  try {
    if (!(await withinRateLimit(deps.database, actor.id, now(), "onboarding-lead", LEAD_RATE_LIMIT))) return json({ error: "Too many searches. Try again later." }, 429, { "retry-after": "3600" });
  } catch { fail("rate_limit", 500); return denied(500, failure); }
  try { return json({ matches: await searchContactsByPhone(await deps.ghl(), phone, LOOKUP_MATCHES) }, 200); }
  catch (error) { fail(error instanceof GhlError ? "ghl_phone" : "phone", 502); return denied(502, failure); }
}

/**
 * Issue #173 (5.1): GET /api/onboarding/contacts/lead?id= answers `{ lead }`, the registration prefill of one GHL contact (names, email, WhatsApp, country, passports,
 * up to 3 positions, level, date of birth; issue #198: the goal, target regions and struggles), and since issue #792 `application`, the lead's own answers a closer may read
 * (the allowlist in lib/lead-application.ts). Nothing else about the contact. Staff only (the setup actor). 404 when GHL has no such contact; a GHL failure 502 (the closer types the fields).
 */
export async function handleLeadPrefill(request: Request, deps: ContactLookupDeps): Promise<Response> {
  const now = deps.now ?? Date.now, failure = "The lead could not be loaded. Type the details.";
  const actor = await setupActor(request, deps, failure);
  if (actor instanceof Response) return actor;
  const params = new URL(request.url).searchParams, id = params.get("id") ?? "";
  if (!LEAD_ID.test(id)) return denied(400, "Choose a lead from the list.");
  try {
    if (!(await withinRateLimit(deps.database, actor.id, now(), "onboarding-lead", LEAD_RATE_LIMIT))) return json({ error: "Too many lookups. Try again later." }, 429, { "retry-after": "3600" });
  } catch { fail("rate_limit", 500); return denied(500, failure); }
  try {
    // Issue #334: the contact, the Line library and the admin's country regions load together.
    const [found, lines, regions] = await Promise.all([deps.ghl().then(config => getLeadContact(config, id)), listLines(deps.database), countryRegions(deps.database)]);
    // Issue #199: a struggle whose Line library row is inactive is not prefilled. Issue #334: the call day counts in the business day; preferred countries map through the regions.
    if (!found) return denied(404, "That lead is no longer in GHL.");
    const lead = leadPrefill(found.contact, found.fields, activeKeys(lines), { today: todayIn(deps.zone || "Asia/Manila", now()), regions });
    // Issue #455: event names and slot names only, never a value.
    for (const line of prefillLogLines("closer", missingSources(found.fields, "closer"), invalidSlots(lead.unmapped))) console.log(line);
    // Only for a closer form open during the release of issue #790: it does not ask for today's regions and has no box for them, so they are left out and the closer ticks its own.
    const prefill = params.get("regions") === "target" ? lead : { ...lead, goals: { ...lead.goals, targetRegions: undefined } };
    return json({ lead: prefill, application: leadApplication(found.contact, found.fields) }, 200);
  } catch (error) { fail(error instanceof GhlError ? "ghl_lead" : "lead", 502); return denied(502, failure); }
}
