import { countryRegionRoute } from "@/server/journey-admin";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** Country regions (issue #201), admins only: PUT `{ country, region }` sets a Window Dates country's region ("none" for no region). */
export async function PUT(request: Request) { return countryRegionRoute(request, { database: await db() }, await sessionUser(request)); }
