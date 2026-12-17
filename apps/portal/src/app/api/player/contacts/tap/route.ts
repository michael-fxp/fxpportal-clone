import { recordContactTap } from "@/server/contact-log";
import { contactLogDeps } from "@/server/contact-log-runtime";
import { playerApi } from "@/server/portal-context";

/** A WhatsApp tap on the player's contacts card (issue #181), sent with sendBeacon. */
export async function POST(request: Request) {
  return playerApi(request, async user => recordContactTap(request, { ...await contactLogDeps(), session: async () => user }));
}
