import { canOnboard } from "@/lib/hubs";
import { suggestQuery } from "@/lib/contact-suggest";
import type { ContactMatchSummary } from "./ghl";
import { sameOrigin } from "./onboarding-contacts";
import { withinRateLimit } from "./onboarding";
import type { OnboardingActor } from "./onboarding";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

/**
 * The portal side of the search engine (plan 0034). The engine is a separate Worker with its own D1 copy of the GHL contacts; the portal reaches it only
 * through the service binding SEARCH_ENGINE, with a bearer token, and the browser never does.
 *
 *  - GET /api/onboarding/contacts/suggest?q=  suggestions for the onboarding form. The gate is the contact lookup's (same origin 403, session 401, an admin or
 *    closer past the first password change 403), then a text of 2 characters at least (400; a longer one is cut to 3 words and 100 characters, issue #642), then a rate limit on its own bucket (429).
 *    Answers id, email, firstName and lastName of at most five contacts, nothing else. Any engine failure answers a generic 502; the form then shows no matches.
 *  - POST /api/search/seed  starts a full load of the contact copy now (admins only, same origin, 3 an hour). GET /api/search/status shows the last run.
 *
 * `engine` is the call to the Worker (see search-engine-runtime.ts); tests pass a fake, so nothing here needs the Cloudflare runtime.
 */
export const SUGGEST_RATE_LIMIT = 600, SEED_RATE_LIMIT = 3, SUGGEST_MATCHES = 5, ENGINE_TIMEOUT_MS = 8000;

/** A call to the engine: the path (and query) and the options. Rejects when the engine is not configured or not reachable. */
export type EngineCall = (path: string, init?: RequestInit) => Promise<Response>;

export type SearchDeps = {
  database: D1Database;
  /** The signed-in account for this request, or null without a valid session. */
  session: (request: Request) => Promise<OnboardingActor | null>;
  engine: EngineCall;
  now?: () => number;
};

const json = (body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const denied = (status: number, error: string) => json({ error }, status);
const fail = (event: string, stage: string, status: number) => console.error(JSON.stringify({ event, stage, status }));
const SUGGEST_FAILED = "The contacts could not be searched. Try again.", ADMIN_ONLY = "Only admins can manage the search index.", ADMIN_FAILED = "The search index could not be reached. Try again.";

/** Asks the engine, with a time limit. Rejects on a network error; the caller decides what a bad status means. */
const ask = (deps: SearchDeps, path: string, init: RequestInit = {}) => deps.engine(path, { ...init, signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS) });

type Gate = { actor: OnboardingActor } | { response: Response };

/** Session and role, in the lookup route's order: 401 without an active session, then 403 for the wrong role or an unfinished first password change. */
async function gate(request: Request, deps: SearchDeps, event: string, allowed: (actor: OnboardingActor) => boolean, refusal: string, failure: string): Promise<Gate> {
  let actor: OnboardingActor | null;
  try { actor = await deps.session(request); } catch { fail(event, "session", 500); return { response: denied(500, failure) }; }
  if (!actor || actor.status !== "active") return { response: denied(401, "Sign in required.") };
  if (!allowed(actor) || actor.mustChangePassword) return { response: denied(403, refusal) };
  return { actor };
}

/** The four fields of a match, and only those, from whatever the engine sent. Undefined when the answer is not the engine's shape. */
function matchesOf(body: unknown): ContactMatchSummary[] | undefined {
  const matches = (body as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(matches)) return undefined;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return matches.slice(0, SUGGEST_MATCHES).filter(match => match && typeof match.id === "string" && match.id).map(match => ({ id: match.id as string, email: text(match.email), firstName: text(match.firstName), lastName: text(match.lastName) }));
}

export async function handleContactSuggest(request: Request, deps: SearchDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  if (!sameOrigin(request)) return denied(403, "Forbidden.");
  const checked = await gate(request, deps, "contact_suggest_failed", actor => canOnboard(actor.role), "Only admins and closers can onboard players.", SUGGEST_FAILED);
  if ("response" in checked) return checked.response;
  const query = suggestQuery(new URL(request.url).searchParams.get("q"));
  if (!query) return denied(400, "Type at least 2 characters.");
  try {
    if (!(await withinRateLimit(deps.database, checked.actor.id, now(), "onboarding-suggest", SUGGEST_RATE_LIMIT))) return json({ error: "Too many searches. Try again later." }, 429, { "retry-after": "3600" });
  } catch { fail("contact_suggest_failed", "rate_limit", 500); return denied(500, SUGGEST_FAILED); }

  try {
    const response = await ask(deps, `/suggest?q=${encodeURIComponent(query)}`);
    if (!response.ok) { fail("contact_suggest_failed", "engine", response.status); return denied(502, SUGGEST_FAILED); }
    const matches = matchesOf(await response.json());
    if (!matches) { fail("contact_suggest_failed", "engine_answer", 502); return denied(502, SUGGEST_FAILED); }
    return json({ matches }, 200);
  } catch { fail("contact_suggest_failed", "engine", 502); return denied(502, SUGGEST_FAILED); }
}

/** Same origin for a POST: the browser's Origin header must be this site (requireSameOrigin). */
function sameOriginPost(request: Request): boolean {
  try { requireSameOrigin(request); return true; } catch { return false; }
}

/** Common checks for the two admin routes: same origin, then an active admin past the first password change. */
async function adminGate(request: Request, deps: SearchDeps, event: string): Promise<Gate> {
  if (!(request.method === "GET" ? sameOrigin(request) : sameOriginPost(request))) return { response: denied(403, "Forbidden.") };
  return gate(request, deps, event, actor => can(actor, "search.admin"), ADMIN_ONLY, ADMIN_FAILED);
}

/** POST /api/search/seed: starts a full load. 202 with the run id; 409 while a run is going; 429 after 3 calls an hour; 502 when the engine cannot be reached. */
export async function handleSearchSeed(request: Request, deps: SearchDeps): Promise<Response> {
  const now = deps.now ?? Date.now, event = "search_seed_failed";
  const checked = await adminGate(request, deps, event);
  if ("response" in checked) return checked.response;
  try {
    if (!(await withinRateLimit(deps.database, checked.actor.id, now(), "search-seed", SEED_RATE_LIMIT))) return json({ error: "Too many seeds this hour. Try again later." }, 429, { "retry-after": "3600" });
  } catch { fail(event, "rate_limit", 500); return denied(500, ADMIN_FAILED); }
  try {
    const response = await ask(deps, "/seed", { method: "POST" });
    if (response.status === 409) return denied(409, "A run is already in progress. Check the status.");
    const body = await response.json().catch(() => null) as { runId?: unknown } | null;
    if (response.status !== 202 || typeof body?.runId !== "string") { fail(event, "engine", response.status); return denied(502, ADMIN_FAILED); }
    return json({ runId: body.runId }, 202);
  } catch { fail(event, "engine", 502); return denied(502, ADMIN_FAILED); }
}

/** GET /api/search/status: the engine's latest run, last good run and contact count, as it reports them. */
export async function handleSearchStatus(request: Request, deps: SearchDeps): Promise<Response> {
  const event = "search_status_failed";
  const checked = await adminGate(request, deps, event);
  if ("response" in checked) return checked.response;
  try {
    const response = await ask(deps, "/status");
    const body = await response.json().catch(() => null) as { run?: unknown; lastSuccess?: unknown; contacts?: unknown } | null;
    if (!response.ok || !body || typeof body.contacts !== "number") { fail(event, "engine", response.status); return denied(502, ADMIN_FAILED); }
    return json({ run: body.run ?? null, lastSuccess: body.lastSuccess ?? null, contacts: body.contacts }, 200);
  } catch { fail(event, "engine", 502); return denied(502, ADMIN_FAILED); }
}
