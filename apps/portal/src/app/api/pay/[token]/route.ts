import { uploadReceipt } from "@/server/payment-links";
import { payDeps } from "@/server/payment-links-runtime";

/** The player's receipt upload. No sign-in: the one-time token in the address is the credential. See src/server/payment-links.ts. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return uploadReceipt(request, await payDeps(request.url), (await params).token);
}
