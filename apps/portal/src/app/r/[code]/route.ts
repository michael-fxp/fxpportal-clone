import { referralCode, referralFormUrl } from "@/lib/referral";
import { referralForm, referralSecret } from "@/server/referral-runtime";

/**
 * Issue #795: the personal referral link. Public, no sign-in: forwards to the application form with the code. It reads nothing, so an old link always forwards and the answer does
 * not tell whether a code exists; the application decides who gets the referral. Without the webhook secret no application can be recorded, so the code is left out. 404 while the
 * form address is not set.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const form = await referralForm(), headers = { "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow" };
  if (!form) return new Response("Not found", { status: 404, headers });
  return new Response(null, { status: 302, headers: { ...headers, location: referralFormUrl(form, await referralSecret() ? referralCode((await params).code) : null) } });
}
