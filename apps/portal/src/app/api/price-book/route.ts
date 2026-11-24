import { db } from "@/server/db";
import { priceBookRoute } from "@/server/price-book";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The Price Book (issue #174): GET the lists, rows and closers; POST a row or a closer's list. Admins only (checked in priceBookRoute). */
async function handle(request: Request) {
  return priceBookRoute(request, { database: await db() }, await sessionUser(request) as { id: string; role: string; status?: string | null } | null);
}
export const GET = handle;
export const POST = handle;
