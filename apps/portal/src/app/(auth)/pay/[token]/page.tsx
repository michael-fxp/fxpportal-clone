import type { Metadata } from "next";
import { headers } from "next/headers";
import { Alert, buttonClass, DetailColumns, DetailHeader, DetailHeaderContact, Icon, PublicLayout, ReceiptSlip } from "@fxp/design-system";
import { PayForm } from "@/components/pay-form";
import { PAYMENT_LINK_INVALID, PAYMENT_LINK_TOO_MANY, PAYMENT_LINK_HOURS, validatePaymentUrl } from "@/lib/payment-link";
import { clientAddress, readPayLink } from "@/server/payment-links";
import { payDeps } from "@/server/payment-links-runtime";

export const dynamic = "force-dynamic";
// The address holds the one-time token: keep it out of search results and out of the Referer header of the provider's page.
export const metadata: Metadata = { title: "Your payment · FutXPerform", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * The player's page (plan 0067, no sign-in): their name and contact read-only in the profile band (plan 0080), the receipt, a Pay now button when the sender gave a payment link, and the receipt upload. A used, replaced, expired or
 * unknown token all show the same words, so the page says nothing about whether a token ever existed. In the (auth) group, like /accept-invite: no sign-in is asked for.
 */
export default async function Pay({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const read = await readPayLink(await payDeps(), token, clientAddress(await headers()));
  if (read.state !== "ready") {
    return (
      <PublicLayout brandLabel="Player Details" brandHref="/login">
        <div className="form-card"><h1>Your payment page</h1><Alert tone="error">{read.state === "limited" ? PAYMENT_LINK_TOO_MANY : PAYMENT_LINK_INVALID}</Alert></div>
      </PublicLayout>
    );
  }
  const { view } = read, { profile } = view, pay = validatePaymentUrl(view.paymentUrl);
  const payNow = pay.ok && pay.url ? <div><a className={buttonClass()} href={pay.url} target="_blank" rel="noopener noreferrer"><Icon name="arrow-up-right" size={16} /> Pay now<span className="sr-only"> (opens your payment page in a new tab)</span></a></div> : null;
  const form = <PayForm token={token} replacing={view.replacing} />;
  return (
    <PublicLayout brandLabel="Player Details" brandHref="/login">
      <div className="admin-grid">
        <div className="page-title">
          <h1>{view.firstName ? `Hi ${view.firstName}` : "Your payment page"}</h1>
          <p className="muted">Check your details, pay, then upload your receipt. If anything is wrong, tell the Fut x Perform team before you pay. This page works for {PAYMENT_LINK_HOURS} hours and stops once your receipt is uploaded.</p>
        </div>
        <DetailHeader titleAs="h2" title={profile.name || profile.email || "Player"} meta={profile.email || profile.whatsapp ? [<DetailHeaderContact key="contact" email={profile.email} phone={profile.whatsapp} />] : []} />
        {view.receipt.details.length > 0
          ? <DetailColumns aside={form}><ReceiptSlip title={view.receipt.title} details={view.receipt.details} total={view.receipt.total} />{payNow}</DetailColumns>
          : <DetailColumns>{payNow}{form}</DetailColumns>}
      </div>
    </PublicLayout>
  );
}
