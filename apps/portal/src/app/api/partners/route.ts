import { db } from "@/server/db";
import { partnersRoute } from "@/server/partners";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The partners list (issue #140), admins only: GET every partner and the import state, POST adds one. */
export async function GET(request: Request) { return partnersRoute(request, { database: await db() }, await sessionUser(request)); }
export async function POST(request: Request) { return partnersRoute(request, { database: await db() }, await sessionUser(request)); }
