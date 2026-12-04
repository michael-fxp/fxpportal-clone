import { db } from "@/server/db";
import { recordFilmingGuide } from "@/server/filming-guide";
import { sessionUser } from "@/server/payment-flow-runtime";

/** Issue #228: the player ticked "I've watched this and understand what to send" after the filming guide played to the end. Own account only; idempotent. */
export async function POST(request: Request) {
  return recordFilmingGuide(request, { database: await db() }, await sessionUser(request));
}
