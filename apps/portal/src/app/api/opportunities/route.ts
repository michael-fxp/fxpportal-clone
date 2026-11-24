import { opportunitiesRoute } from "@/server/journey-admin";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The Opportunities log (issue #179), admins only: GET the rows, POST a new one. */
export async function GET(request: Request) { return opportunitiesRoute(request, { database: await db() }, await sessionUser(request)); }
export async function POST(request: Request) { return opportunitiesRoute(request, { database: await db() }, await sessionUser(request)); }
