import { addContactNote, getContactLog } from "@/server/contact-log";
import { contactLogDeps } from "@/server/contact-log-runtime";

/** The registration's contact log (issue #181): WhatsApp taps and staff notes. Admins, and the closer who onboarded the player. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return getContactLog(request, await contactLogDeps(), (await params).id);
}

/** Adds a staff note (add only). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return addContactNote(request, await contactLogDeps(), (await params).id);
}
