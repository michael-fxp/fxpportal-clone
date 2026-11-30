import { db } from "@/server/db";
import { playerPartnersRoute } from "@/server/partners";
import { sessionUser } from "@/server/payment-flow-runtime";

/** A player's partners (issue #140), admins only: GET them and every partner, PUT `{ partnerIds }` replaces them. D1 only, never GHL. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return playerPartnersRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return playerPartnersRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
