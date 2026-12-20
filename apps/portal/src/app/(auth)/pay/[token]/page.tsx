import type { Metadata } from "next";
import { headers } from "next/headers";
import { Alert, PublicLayout } from "@fxp/design-system";
import { PayView } from "@/components/pay-view";
import { PAYMENT_LINK_INVALID, PAYMENT_LINK_TOO_MANY } from "@/lib/payment-link-copy";
import { clientAddress, readPayLink } from "@/server/payment-links";
import { payDeps } from "@/server/payment-links-runtime";

export const dynamic = "force-dynamic";
// The address holds the one-time token: keep it out of search results and out of the Referer header of the provider's page.
export const metadata: Metadata = { title: "Your payment · FUTXPERFORM", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * The player's page (plan 0067, no sign-in): their name and contact read-only in the profile band (plan 0080), then one card with the receipt, a Pay now button when the sender gave a payment link, and the receipt upload (`PayView`, plan 0088). A used, replaced, expired or
 * unknown token all show the same words, so the page says nothing about whether a token ever existed. In the (auth) group, like /accept-invite: no sign-in is asked for.
 */
export default async function Pay({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const read = await readPayLink(await payDeps(), token, clientAddress(await headers()));
  if (read.state !== "ready") {
    return (
      <PublicLayout brandLabel="Player Details" brandHref="/login" playerTheme>
        <div className="form-card"><h1 className="sr-only">Your payment page</h1><Alert tone="error" title={read.state === "limited" ? "Too many attempts" : "Link no longer valid"}>{read.state === "limited" ? PAYMENT_LINK_TOO_MANY : PAYMENT_LINK_INVALID}</Alert></div>
      </PublicLayout>
    );
  }
  return <PublicLayout brandLabel="Player Details" brandHref="/login" playerTheme><PayView token={token} view={read.view} /></PublicLayout>;
}
