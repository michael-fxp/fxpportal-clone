import { resultsRoute } from "@/server/journey-admin";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The Results list (issue #184), admins only: GET the rows, POST a new one. */
export async function GET(request: Request) { return resultsRoute(request, { database: await db() }, await sessionUser(request)); }
export async function POST(request: Request) { return resultsRoute(request, { database: await db() }, await sessionUser(request)); }
