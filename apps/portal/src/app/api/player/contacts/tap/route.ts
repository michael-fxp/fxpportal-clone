import { recordContactTap } from "@/server/contact-log";
import { contactLogDeps } from "@/server/contact-log-runtime";

/** A WhatsApp tap on the player's contacts card (issue #181), sent with sendBeacon. */
export async function POST(request: Request) {
  return recordContactTap(request, await contactLogDeps());
}
