import { db } from "@/server/db";
import { partnerCountriesRoute } from "@/server/partners";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The countries a partner covers (issue #268), admins only: PUT `{ countries }` replaces them. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return partnerCountriesRoute(request, { database: await db() }, await sessionUser(request), (await params).id);
}
