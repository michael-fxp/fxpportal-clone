import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { partnerImportRoute } from "@/server/partners";
import { sessionUser } from "@/server/payment-flow-runtime";

/** The one-time import of the GHL Partner Access values (issue #140), admins only. It only reads GHL. */
export async function POST(request: Request) { return partnerImportRoute(request, { database: await db(), config: ghlConfig }, await sessionUser(request)); }
