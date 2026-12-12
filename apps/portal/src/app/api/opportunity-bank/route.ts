import { bankListRoute } from "@/server/opportunity-bank";
import { db } from "@/server/db";
import { sessionUser } from "@/server/session-user";

/** Issue #462: the Opportunity Bank, admins and Recruitment staff (`opportunities.manage`): GET every row, POST a new one. */
export async function GET(request: Request) { return bankListRoute(request, { database: await db() }, await sessionUser(request)); }
export async function POST(request: Request) { return bankListRoute(request, { database: await db() }, await sessionUser(request)); }
