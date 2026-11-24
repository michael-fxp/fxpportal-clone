import { lineLibraryRoute } from "@/server/line-library";
import { db } from "@/server/db";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The Line library (issue #199), admins only: GET the rows. There is no create. */
export async function GET(request: Request) { return lineLibraryRoute(request, { database: await db() }, await sessionUser(request)); }
