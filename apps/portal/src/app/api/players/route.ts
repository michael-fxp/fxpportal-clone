import { z } from "zod";
import { PLAYER_TABS, POSITIONS, hasAdvanced } from "@/lib/players";
import type { AdvancedFilters, Player } from "@/lib/players";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { onboardingPage } from "@/server/onboarding-registrations";
import { openPauseReasons, paymentPlans } from "@/server/player-workflow";
import { isSeeded, listPlayers } from "@/server/players-store";

const list = z.array(z.string().trim().min(1).max(80)).max(30);
const query = z.object({
  tab: z.enum(PLAYER_TABS).default("active"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().max(100).optional(),
  countries: list.optional(), partners: list.optional(), preferred: list.optional(),
  positions: z.array(z.enum(POSITIONS)).max(10).optional(),
  ageMin: z.coerce.number().int().min(0).max(120).optional(), ageMax: z.coerce.number().int().min(0).max(120).optional(),
  tm: z.enum(["0", "1"]).optional(),
  club: z.enum(["signed", "free_agent"]).optional(),
  status: z.enum(["EU", "Non-EU"]).optional(),
});

/**
 * One page of a Players tab from D1 (plan 0083 PR B), with no GHL call. Admins only (Players is not a hub).
 * Until the seed is applied it answers 200 with `seeded: false` and no D1 players, so the page shows "Not seeded yet" with the link to the import;
 * the Onboarding tab still lists the saved registrations then (staging is never seeded).
 */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (current.user.role !== "admin") return Response.json({ error: "Not allowed." }, { status: 403 });
    const search = new URL(request.url).searchParams, raw: Record<string, unknown> = {};
    for (const key of ["tab", "page", "pageSize", "q", "ageMin", "ageMax", "tm", "club", "status"]) if (search.get(key)) raw[key] = search.get(key);
    for (const key of ["countries", "partners", "preferred", "positions"]) if (search.getAll(key).length) raw[key] = search.getAll(key);
    const parsed = query.safeParse(raw);
    if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const { tab, page, pageSize, q, tm, ...rest } = parsed.data;
    const advanced: AdvancedFilters = { ...rest, tm: tm === undefined ? undefined : tm === "1" };
    const database = await db();
    if (!(await isSeeded(database))) {
      const registrations = tab === "onboarding" && !hasAdvanced(advanced) ? await onboardingPage(database, { page, pageSize, q, players: false }) : { rows: [], total: 0, page, pageSize };
      return Response.json({ seeded: false, ...registrations }, { headers: { "cache-control": "no-store" } });
    }
    // The Onboarding tab also lists the registrations saved from the Onboard Player form and not approved yet; advanced filters match the players' list columns only.
    const result = tab === "onboarding" && !hasAdvanced(advanced)
      ? await onboardingPage(database, { page, pageSize, q })
      : await listPlayers(database, { tab, page, pageSize, q, advanced });
    if (tab === "paused" && result.rows.length) {
      // Reasons come from the portal's own record; a lookup failure only hides the tooltips.
      const reasons = await openPauseReasons(database, result.rows.map(row => row.id)).catch(() => ({} as Record<string, string>));
      result.rows = result.rows.map(row => ({ ...row, pauseReason: reasons[row.id] ?? "" }));
    }
    const contactIds = result.rows.filter(row => !row.registration).map(row => row.id);
    if (contactIds.length) {
      // The portal's plan wins, `custom` included; only a player with no portal plan keeps the value GHL had at the last import. A lookup failure leaves those in place.
      const plans = await paymentPlans(database, contactIds).catch(() => {
        console.error(JSON.stringify({ event: "players_plan_lookup_failed" }));
        return {} as Record<string, Player["paymentPlan"]>;
      });
      result.rows = result.rows.map(row => row.registration ? row : ({ ...row, paymentPlan: plans[row.id] ?? row.paymentPlan }));
    }
    return Response.json({ seeded: true, ...result }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "players_api_failed" }));
    return Response.json({ error: "Players could not be loaded." }, { status: 500 });
  }
}
