import type { Metadata } from "next";
import { Card, PublicLayout } from "@fxp/design-system";
import { TERMS_OF_SERVICE, TERMS_VERSION } from "@/lib/payment-plan";

export const metadata: Metadata = { title: "Terms of Service · FUTXPERFORM" };

/**
 * Issues #178 and #180: the public FUTXPERFORM Terms of Service, the page the Acceptance Letter's small print ("Paying confirms you accept the FUTXPERFORM Terms of Service") and the
 * payment screen's "I sent it" tick link to. The same text and version the player accepts with that tick. In the (auth) group: no sign-in is asked for.
 */
export default function Terms() {
  return (
    <PublicLayout brandLabel="Terms of Service" brandHref="/login" playerTheme>
      <Card className="terms-card">
        <h1>FUTXPERFORM Terms of Service</h1>
        <p className="muted">Version {TERMS_VERSION}</p>
        {TERMS_OF_SERVICE.map(section => <section key={section.title}><h2 className="section-title">{section.title}</h2><p>{section.body}</p></section>)}
      </Card>
    </PublicLayout>
  );
}
