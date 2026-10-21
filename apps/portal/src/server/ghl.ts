import { getCloudflareContext } from "@opennextjs/cloudflare";
import { hasAdvanced, matchFieldDefs, mapPlayer, matchesAdvanced, tabFilters } from "@/lib/players";
import type { AdvancedFilters, FieldDefs, GhlContact, GhlField, GhlFilter, Player, PlayerTab } from "@/lib/players";

const BASE = "https://services.leadconnectorhq.com", VERSION = "2021-07-28", FIELD_TTL_MS = 60 * 60 * 1000;

export type GhlConfig = { token: string; locationId: string; contactType: string; fetchImpl?: typeof fetch };
export class GhlError extends Error { constructor(message: string, readonly status = 502) { super(message); } }

/** GHL settings from Worker secrets/vars, falling back to process.env in local dev. The token never leaves the server. */
export async function ghlConfig(): Promise<GhlConfig> {
  const { env } = await getCloudflareContext({ async: true });
  const runtime = env as unknown as Record<string, unknown>;
  const read = (key: string) => (typeof runtime[key] === "string" ? (runtime[key] as string) : process.env[key])?.trim();
  const token = read("GHL_PRIVATE_TOKEN"), locationId = read("GHL_LOCATION_ID");
  if (!token || !locationId) throw new GhlError("Player data is not configured.", 503);
  return { token, locationId, contactType: (read("REQUIRED_CONTACT_TYPE") || "Customer").toLowerCase() };
}

async function ghl(config: GhlConfig, path: string, init: RequestInit = {}): Promise<unknown> {
  const call = config.fetchImpl ?? fetch;
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await call(`${BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${config.token}`, Version: VERSION, Accept: "application/json", "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000) });
    } catch {
      if (attempt < 2) { await new Promise(resolve => setTimeout(resolve, 300 * 2 ** attempt)); continue; }
      throw new GhlError("Player data is unavailable. Try again.", 504);
    }
    if (response.ok) return response.json();
    if ((response.status === 429 || response.status >= 500) && attempt < 2) { await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt)); continue; }
    console.error(JSON.stringify({ event: "ghl_request_failed", path, status: response.status }));
    throw new GhlError("Player data could not be loaded.", response.status === 429 ? 503 : 502);
  }
}

let fieldCache: { at: number; defs: FieldDefs } | undefined, inflight: Promise<FieldDefs> | undefined;
export function resetFieldCache() { fieldCache = undefined; inflight = undefined; }

export async function getFieldDefs(config: GhlConfig): Promise<FieldDefs> {
  if (fieldCache && Date.now() - fieldCache.at < FIELD_TTL_MS) return fieldCache.defs;
  inflight ??= (async () => {
    const data = await ghl(config, `/locations/${encodeURIComponent(config.locationId)}/customFields?model=contact`) as { customFields?: GhlField[] };
    const defs = matchFieldDefs(data.customFields ?? []);
    fieldCache = { at: Date.now(), defs };
    return defs;
  })().finally(() => { inflight = undefined; });
  return inflight;
}

export type PlayerPage = { rows: Player[]; total: number; page: number; pageSize: number };

const ALL_PAGE_SIZE = 100, ALL_MAX_PAGES = 10;

async function searchPage(config: GhlConfig, filters: GhlFilter[], page: number, pageLimit: number, q?: string) {
  const body: Record<string, unknown> = { locationId: config.locationId, page, pageLimit, filters };
  if (q?.trim()) body.query = q.trim();
  const data = await ghl(config, "/contacts/search", { method: "POST", body: JSON.stringify(body) }) as { contacts?: GhlContact[]; total?: number };
  return { contacts: data.contacts ?? [], total: Number(data.total) || 0 };
}

/** Every contact matching the filters, up to 1000 (the account has a few hundred players). */
async function searchAll(config: GhlConfig, filters: GhlFilter[], q?: string) {
  const all: GhlContact[] = [];
  for (let page = 1; page <= ALL_MAX_PAGES; page++) {
    const result = await searchPage(config, filters, page, ALL_PAGE_SIZE, q);
    all.push(...result.contacts);
    if (result.contacts.length < ALL_PAGE_SIZE || all.length >= result.total) break;
  }
  return all;
}

/**
 * One page of players for a tab. Without advanced filters, filtering, search and paging all run in GHL.
 * With them, the tab's players are loaded, filtered here and paged in memory.
 */
export async function listPlayers(config: GhlConfig, options: { tab: PlayerTab; page: number; pageSize: number; q?: string; advanced?: AdvancedFilters }): Promise<PlayerPage> {
  const defs = await getFieldDefs(config);
  const pageSize = Math.min(100, Math.max(1, options.pageSize)), page = Math.max(1, options.page);
  const filters: GhlFilter[] = [{ field: "type", operator: "eq", value: config.contactType }, ...tabFilters(options.tab, defs)];
  if (!options.advanced || !hasAdvanced(options.advanced)) {
    const result = await searchPage(config, filters, page, pageSize, options.q);
    return { rows: result.contacts.map(contact => mapPlayer(contact, defs)), total: result.total, page, pageSize };
  }
  const matches = (await searchAll(config, filters, options.q)).map(contact => mapPlayer(contact, defs)).filter(player => matchesAdvanced(player, options.advanced!));
  return { rows: matches.slice((page - 1) * pageSize, page * pageSize), total: matches.length, page, pageSize };
}

export type PlayerFacets = { countries: string[]; partners: string[]; preferred: string[] };
let facetCache: { at: number; facets: PlayerFacets } | undefined;
export function resetFacetCache() { facetCache = undefined; }

/** Suggestions for the filter inputs: the distinct values across all players, most common first. Cached for 10 minutes. */
export async function playerFacets(config: GhlConfig): Promise<PlayerFacets> {
  if (facetCache && Date.now() - facetCache.at < 10 * 60 * 1000) return facetCache.facets;
  const defs = await getFieldDefs(config);
  const players = (await searchAll(config, [{ field: "type", operator: "eq", value: config.contactType }])).map(contact => mapPlayer(contact, defs));
  const top = (lists: string[][]) => {
    const counts = new Map<string, number>();
    for (const value of lists.flat()) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value).slice(0, 200);
  };
  const facets = { countries: top(players.map(p => p.passportCountry)), partners: top(players.map(p => p.partners)), preferred: top(players.map(p => p.preferredCountries)) };
  facetCache = { at: Date.now(), facets };
  return facets;
}

export type PlayerCounts = Record<PlayerTab, number>;
let countCache: { at: number; counts: PlayerCounts } | undefined;
export function resetCountCache() { countCache = undefined; }

/** Player totals per tab (the tabs do not overlap), for the dashboard. One tiny GHL query per tab, cached for a minute. */
export async function playerCounts(config: GhlConfig): Promise<PlayerCounts> {
  if (countCache && Date.now() - countCache.at < 60_000) return countCache.counts;
  const tabs: PlayerTab[] = ["active", "completed", "paused", "onboarding"];
  const totals = await Promise.all(tabs.map(async tab => (await listPlayers(config, { tab, page: 1, pageSize: 1 })).total));
  const counts = Object.fromEntries(tabs.map((tab, index) => [tab, totals[index]])) as PlayerCounts;
  countCache = { at: Date.now(), counts };
  return counts;
}
