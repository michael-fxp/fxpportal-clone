import type { Metadata } from "next";
import { Alert, Card, PublicLayout } from "@fxp/design-system";
import { PRIVACY_CONTACT_PENDING, PRIVACY_DRAFT_HEADING, PRIVACY_DRAFT_NOTE, PRIVACY_IS_DRAFT, PRIVACY_POLICY, PRIVACY_TITLE, PRIVACY_VERSION, privacyContact } from "@/lib/privacy";
import { envValue } from "@/server/runtime-env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy Policy · FUTXPERFORM" };

/**
 * Issue #279: the public Privacy Policy, next to the Terms of Service in the (auth) group, so it opens signed out. The text, version and contact all come from `lib/privacy.ts`;
 * while FXP's text is not in, it shows the clearly marked draft. The contact falls back to the first email of SUPPORT_CONTACT.
 */
export default async function Privacy() {
  const contact = privacyContact(await envValue("SUPPORT_CONTACT").catch(() => undefined));
  return (
    <PublicLayout brandLabel={PRIVACY_TITLE} brandHref="/login" playerTheme>
      <Card className="terms-card">
        <h1>FUTXPERFORM {PRIVACY_TITLE}</h1>
        <p className="muted">Version {PRIVACY_VERSION}</p>
        {PRIVACY_IS_DRAFT && <div className="privacy-draft"><Alert tone="warning" title={PRIVACY_DRAFT_HEADING}>{PRIVACY_DRAFT_NOTE}</Alert></div>}
        {PRIVACY_POLICY.map(section => <section key={section.title}><h2 className="section-title">{section.title}</h2><p>{section.body}</p></section>)}
        <section>
          <h2 className="section-title">Privacy contact</h2>
          <p>{contact ? <a className="link" href={`mailto:${contact}`}>{contact}</a> : PRIVACY_CONTACT_PENDING}</p>
        </section>
      </Card>
    </PublicLayout>
  );
}
