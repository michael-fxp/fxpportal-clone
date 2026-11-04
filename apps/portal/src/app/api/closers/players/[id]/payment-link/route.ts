import { sendPaymentLink } from "@/server/payment-links";
import { sendDeps } from "@/server/payment-links-runtime";

/** Send (or send again) the player's one-time payment link from the player page. Admins and the closer who submitted the player only; see src/server/payment-links.ts. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return sendPaymentLink(request, await sendDeps(request.url), (await params).id);
}
