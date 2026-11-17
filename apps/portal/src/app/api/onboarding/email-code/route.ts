import { handleSendCode } from "@/server/email-verification";
import { codeDeps } from "@/server/email-verification-runtime";

/** Send a 6-digit code to the player email (plan 0106). Admins and closers only; see src/server/email-verification.ts for the checks. */
export async function POST(request: Request) {
  try {
    return await handleSendCode(request, await codeDeps(request.url));
  } catch {
    console.error(JSON.stringify({ event: "email_code_unhandled" }));
    return Response.json({ error: "The code could not be sent. Try again later." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
