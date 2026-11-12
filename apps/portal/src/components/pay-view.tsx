import { Fragment } from "react";
import type { ReactNode } from "react";
import { buttonClass, Card, DetailHeader, DetailHeaderContact, Divider, Icon, ReceiptSlip } from "@fxp/design-system";
import { validatePaymentUrl } from "@/lib/payment-link";
import type { PayView as View } from "@/server/payment-links";
import { PayForm } from "./pay-form";

/**
 * What a working payment link shows (plans 0067, 0080 and 0088): the greeting as the page's h1 for screen readers, the header band with the player's initials, name, email and WhatsApp number
 * (`view.profile`, three values and nothing else from the answers: this page has no sign-in), then one card: the receipt, Pay now when the sender gave a payment link, and the upload form,
 * with a dashed line between them, like the receipt's total line. Kept apart from the page so the markup tests can render it without a database.
 */
export function PayView({ token, view }: { token: string; view: View }) {
  const { profile } = view, pay = validatePaymentUrl(view.paymentUrl);
  const blocks: [string, ReactNode][] = [
    ...(view.receipt.details.length > 0 ? [["receipt", <ReceiptSlip title={view.receipt.title} details={view.receipt.details} total={view.receipt.total} />] as [string, ReactNode]] : []),
    ...(pay.ok && pay.url ? [["pay", <div><a className={buttonClass()} href={pay.url} target="_blank" rel="noopener noreferrer"><Icon name="arrow-up-right" size={16} /> Pay now<span className="sr-only"> (opens your payment page in a new tab)</span></a></div>] as [string, ReactNode]] : []),
    ["form", <PayForm token={token} replacing={view.replacing} bare />],
  ];
  return (
    <div className="admin-grid">
      <h1 className="sr-only">{view.firstName ? `Hi ${view.firstName}` : "Your payment page"}</h1>
      <DetailHeader titleAs="h2" title={profile.name || profile.email || "Player"} meta={profile.email || profile.whatsapp ? [<DetailHeaderContact key="contact" email={profile.email} phone={profile.whatsapp} />] : []} />
      <Card className="pay-card">
        {blocks.map(([key, block], index) => <Fragment key={key}>{index > 0 && <Divider variant="dashed" />}{block}</Fragment>)}
      </Card>
    </div>
  );
}
