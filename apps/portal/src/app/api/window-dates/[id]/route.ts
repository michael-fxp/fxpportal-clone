import { windowRoute } from "@/server/journey-admin";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** One Window Dates row (issue #179), admins only: PATCH the fields, or DELETE it. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return windowRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return windowRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
