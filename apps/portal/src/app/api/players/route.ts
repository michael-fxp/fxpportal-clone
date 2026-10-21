import { z } from "zod";
import { PLAYER_TABS, POSITIONS } from "@/lib/players";
import type { AdvancedFilters } from "@/lib/players";
import { getAuth } from "@/server/auth";
import { GhlError, ghlConfig, listPlayers } from "@/server/ghl";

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

/** Admins, or staff with the Player Management hub. */
export async function GET(request: Request) {
  try {
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    if (!current?.user || current.user.status !== "active") return Response.json({ error: "Sign in required." }, { status: 401 });
    if (!current.user.hubs.includes("player_management")) return Response.json({ error: "Not allowed." }, { status: 403 });
    const search = new URL(request.url).searchParams, raw: Record<string, unknown> = {};
    for (const key of ["tab", "page", "pageSize", "q", "ageMin", "ageMax", "tm", "club", "status"]) if (search.get(key)) raw[key] = search.get(key);
    for (const key of ["countries", "partners", "preferred", "positions"]) if (search.getAll(key).length) raw[key] = search.getAll(key);
    const parsed = query.safeParse(raw);
    if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const { tab, page, pageSize, q, tm, ...rest } = parsed.data;
    const advanced: AdvancedFilters = { ...rest, tm: tm === undefined ? undefined : tm === "1" };
    return Response.json(await listPlayers(await ghlConfig(), { tab, page, pageSize, q, advanced }), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof GhlError) return Response.json({ error: error.message }, { status: error.status });
    console.error(JSON.stringify({ event: "players_api_failed" }));
    return Response.json({ error: "Players could not be loaded." }, { status: 500 });
  }
}
