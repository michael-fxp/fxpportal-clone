import { emailOk } from "@/lib/onboarding";
import { canOnboard } from "@/lib/hubs";
import { GhlError, searchContactsByEmail } from "./ghl";
import type { ContactMatchSummary, GhlConfig } from "./ghl";
import { withinRateLimit } from "./onboarding";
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
};

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const denied = (status: number, error: string) => json({ error }, status);
const fail = (stage: string, status: number) => console.error(JSON.stringify({ event: "contact_lookup_failed", stage, status }));

/** Results by account and email. Process-local, so it only saves repeat calls; it is never the source of truth. */
const cache = new Map<string, { at: number; matches: ContactMatchSummary[] }>();
export function resetContactLookupCache() { cache.clear(); }

/**
 * Same origin for a GET from the form: the browser's Sec-Fetch-Site must say same-origin when it sends one, and an Origin header, when present, must be
 * this origin. Cross-site and same-site requests are refused.
 */
export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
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
