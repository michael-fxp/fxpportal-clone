/**
 * Pure guards of the capture (issue #682): which hosts it may touch, whether staging is ready, and which failed responses, console errors and page errors a run may show.
 * No I/O here, so `guards.test.mjs` runs them without a browser, a database or a network.
 */

export const STAGING_ORIGIN = "https://portal-staging.futxperform1.workers.dev";
export const AIRWALLEX_DEMO_BASE = "https://api-demo.airwallex.com";
export const GENERATOR_ORIGIN = "https://futxperform.com";

/** Why `url` is not the staging portal, or null. Exact origin only: no other host, no port, no credentials in the URL. */
export function stagingRefusal(url) {
  let u;
  try { u = new URL(url); } catch { return `${String(url).slice(0, 60)} is not a URL.`; }
  if (u.origin !== STAGING_ORIGIN || u.username || u.password) return `${u.origin} is not the staging portal (${STAGING_ORIGIN}). The capture never runs anywhere else.`;
  return null;
}

/** Why `base` is not the Airwallex demo (Sandbox) API, or null. The live API and every other host are refused. */
export function airwallexRefusal(base) {
  let u;
  try { u = new URL(base); } catch { return `${String(base).slice(0, 60)} is not a URL.`; }
  if (u.origin !== AIRWALLEX_DEMO_BASE || u.username || u.password) return `${u.origin} is not the Airwallex demo API (${AIRWALLEX_DEMO_BASE}).`;
  return null;
}

/** Why `/api/health` does not allow a run, or null: it must say staging, ready, and the version of `apps/portal` on main. */
export function healthRefusal(health, wantVersion) {
  if (!health || typeof health !== "object") return "/api/health did not answer with JSON.";
  if (health.environment !== "staging") return `/api/health says environment "${health.environment}", not staging.`;
  if (health.ready !== true) return "/api/health says staging is not ready (a deploy may be running).";
  if (wantVersion && health.version !== wantVersion) return `staging runs ${health.version}, main has ${wantVersion}: the capture films main. Deploy staging first (or wait for it).`;
  return null;
}

/** Why the GHL sync switch (issue #329, a `ghl_staging_writes` row in portal_settings, or the Settings API) allows no run, or null. While it is on, staging writes to the PRODUCTION GHL location. */
export function ghlRefusal({ settingRows, apiSync }) {
  if ((settingRows ?? []).length) return "a ghl_staging_writes row exists in staging portal_settings: the GHL sync switch is on, so staging would write to the production GHL location. Turn it off in Settings first.";
  if (apiSync?.on) return "Settings > GHL sync is on: turn it off before the capture (no GHL writes).";
  if (apiSync === undefined || apiSync === null) return "Settings > GHL sync could not be read.";
  return null;
}

/**
 * The generator tab (issue #675, decision 4) loads the website's page with the player's answers in its address. Shopify's own storefront analytics on the store's domain (the page view and
 * its events) record that address, so the player's name reaches the owner's own store at futxperform.com, exactly as when an admin clicks Open. Nothing else may carry the name: not another
 * host, not another path. `named`: the requests of the tab that held the name, as { host, method, path }. Answers the ones this does not excuse.
 */
export const GENERATOR_ANALYTICS = /^\/(\.well-known\/shopify\/monorail\/|api\/event\/collect$)/;
export const generatorLeaks = named => named.filter(x => !(x.host === new URL(GENERATOR_ORIGIN).host && x.method === "POST" && GENERATOR_ANALYTICS.test(x.path)));

/** A test player's address: a throwaway @example.test one, or the owner's chpecson+<label>@gmail.com. The film never shows or touches any other. */
export const isTestAddress = email => /^[^@\s]+@example\.test$/i.test(email ?? "") || /^chpecson\+[\w.-]+@gmail\.com$/i.test(email ?? "");
/** The only SQL the capture's reader may run: one SELECT (or WITH), nothing that writes. A PRAGMA can set a value, so it is refused; the schema is read through the `pragma_*()` functions inside a SELECT. */
export const isReadOnlySql = sql => /^\s*(SELECT|WITH)\b/i.test(sql) && !/;\s*\S/.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH)\b/i.test(sql.replace(/'[^']*'/g, "''"));

/**
 * Responses (status >= 400) a run may see on the portal. Each entry says why. Anything else fails the step.
 * `max`: how often it may happen in the whole run.
 */
export const ALLOWED_RESPONSES = [
  { method: "GET", path: /^\/api\/auth\/get-session$/, status: [401], reason: "a signed-out page (the set-password link, before the player signs in) asks for its session once and is told there is none" },
  { method: "POST", path: /^\/api\/web-vitals$/, status: [401, 403], reason: "the web-vitals beacon is refused while no session cookie fits it (signed-out pages)" },
];
/** Failed requests the browser reports without a status. */
export const ALLOWED_FAILURES = [
  { text: /^GET \/api\/notifications(\?|\s).*(ERR_ABORTED|aborted)/i, reason: "the bell's poll is cancelled when a page navigates away" },
  { text: /^(POST|PUT) \/api\/(player\/[\w/-]+|notifications\/read) answered 2\d\d then net::ERR_ABORTED$/, reason: "a player write (`/api/player/…`) or the bell's read: the page reloads its data (`location.reload()` or a refresh after `response.ok`) as soon as the server has answered OK, before it reads the body, so the browser reports the finished POST as cancelled; the step's database check proves the save" },
  { text: /^(POST|PUT|DELETE) \/api\/videos\/[\w-]+\/(items\/[\w-]+|[\w-]+) answered 2\d\d then net::ERR_ABORTED$/, reason: "the video boards (Videos, the Editor's Task Board) reload the card as soon as a save (assign, start, a deliverable, final check) answers OK, before the body is read; the step's database check proves the save" },
  { text: /^PATCH \/api\/opportunity-requests\/[\w-]+ answered 2\d\d then net::ERR_ABORTED$/, reason: "the staff's request status (Sent to club on /opportunities) refreshes the page as soon as the PATCH answers OK, before the body is read; the step's database check (`opportunity_requests.status`) proves the save" },
  { text: /^GET \S+ failed net::ERR_ABORTED$/, reason: "the browser cancels a GET the page no longer needs (a fetch aborted when a modal closes or the page navigates away); a cancelled POST, PUT or PATCH is never allowed" },
];
/** Console errors that are the browser's own notice for an allowed response above. */
export const ALLOWED_CONSOLE = [];

/**
 * Splits a log into what is expected (with its reason) and what is not.
 * `log`: { network: ["POST /api/x 409", ...], console: ["error: ...", ...], pageErrors: [...] }. `used`: a Map the caller keeps for the whole run (counts entries with a `max`).
 */
export function classify(log, { used = new Map(), responses = ALLOWED_RESPONSES, failures = ALLOWED_FAILURES, consoles = ALLOWED_CONSOLE } = {}) {
  const expected = [], unexpected = { network: [], console: [], pageErrors: [...(log.pageErrors ?? [])] }, allowedStatus = new Set();
  for (const line of log.network ?? []) {
    const match = /^(\w+) (\S+) (\d{3})$/.exec(line);
    const found = match && responses.find(entry => entry.method === match[1] && entry.path.test(match[2].split("?")[0]) && entry.status.includes(Number(match[3])) && (!entry.max || (used.get(entry) ?? 0) < entry.max));
    const failed = failures.find(entry => entry.text.test(line));
    if (found) { used.set(found, (used.get(found) ?? 0) + 1); allowedStatus.add(Number(match[3])); expected.push({ line, reason: found.reason }); }
    else if (failed) expected.push({ line, reason: failed.reason });
    else unexpected.network.push(line);
  }
  for (const line of log.console ?? []) {
    if (!line.startsWith("error")) continue;
    const found = consoles.find(entry => entry.text.test(line));
    // The browser also logs "Failed to load resource: ... status of 401" for a response that was allowed above: only an allowed status is excused, and only while nothing unexpected failed.
    const echoStatus = /Failed to load resource: the server responded with a status of (\d{3})/.exec(line)?.[1];
    const echo = echoStatus !== undefined && allowedStatus.has(Number(echoStatus)) && unexpected.network.length === 0;
    if (found) expected.push({ line, reason: found.reason }); else if (echo) expected.push({ line, reason: "the browser's echo of an allow-listed response" }); else unexpected.console.push(line);
  }
  return { expected, unexpected, clean: !unexpected.network.length && !unexpected.console.length && !unexpected.pageErrors.length };
}

/** Collects one run's log, page by page. `watch(page)` listens on a Playwright page of the portal; pages of other hosts (the CV Generator, the local mail view) are not the portal's and are not counted. */
export function makeLog(host) {
  const entries = { network: [], console: [], pageErrors: [] };
  return {
    entries,
    watch(page, label = "page") {
      const own = url => { try { return new URL(url).host === host; } catch { return false; } };
      const path = url => { const u = new URL(url); return u.pathname + u.search; };
      // A write the server answered before the page went away is remembered: if the browser then reports it as cancelled, the line says so (the allow-list names the few it excuses).
      const answered = new WeakMap();
      page.on("response", r => { if (!own(r.url())) return; if (r.status() >= 400) entries.network.push(`${r.request().method()} ${path(r.url())} ${r.status()}`); else if (r.request().method() !== "GET") answered.set(r.request(), r.status()); });
      page.on("requestfailed", r => { if (!own(r.url())) return; const status = answered.get(r), error = r.failure()?.errorText ?? ""; entries.network.push(status ? `${r.method()} ${path(r.url())} answered ${status} then ${error}` : `${r.method()} ${path(r.url())} failed ${error}`.trim()); });
      page.on("console", m => { if (m.type() === "error" && own(page.url())) entries.console.push(`error: [${label}] ${m.text().slice(0, 300)}`); });
      page.on("pageerror", e => { if (own(page.url())) entries.pageErrors.push(`[${label}] ${String(e?.message ?? e).slice(0, 300)}`); });
    },
    /** What was logged since the last call, classified. */
    drain(used) {
      const taken = { network: entries.network.splice(0), console: entries.console.splice(0), pageErrors: entries.pageErrors.splice(0) };
      return { taken, ...classify(taken, { used }) };
    },
  };
}
