"use client";
import { useState } from "react";
import { Alert, Button, DocumentLink, DocumentList, HomeGreeting, HomeSection, PlayerShell, ReadinessPanel, StatusBadge, StatusCard } from "@fxp/design-system";
import { PARENT_COPY } from "@/lib/parent-view";
import type { ParentChildView } from "@/lib/parent-view";

/** One linked child (issue #270): payments with the overdue state, the Window ready score before the profile is live or the status stage after, then the documents. Read only. */
function ChildBlock({ child, heading, invoicing }: { child: ParentChildView; heading: boolean; invoicing: boolean }) {
  return (
    <article className="ds-home parent-page__child" aria-label={child.name}>
      {heading && <h2 className="ds-home-section__title">{child.name}</h2>}
      <HomeSection title={PARENT_COPY.payments}>
        {child.payment ? (
          <div className="fxp-stack">
            <p><StatusBadge tone={child.payment.tone} icon={child.payment.overdue ? "warning" : undefined}>{child.payment.label}</StatusBadge></p>
            {child.payment.detail && <p>{child.payment.detail}</p>}
            {child.payment.overdue && <Alert tone="error" title="Payment overdue">{child.payment.overdue}</Alert>}
          </div>
        ) : <p className="muted">{PARENT_COPY.noPlan}</p>}
      </HomeSection>
      {child.stage
        ? <StatusCard eyebrow={PARENT_COPY.status} title={child.stage.title} meta={child.stage.meta} stage={child.stage.stage} total={child.stage.total} />
        : child.readiness
          ? <ReadinessPanel score={child.readiness.score} caption={PARENT_COPY.progress} line={PARENT_COPY.progressLine} items={child.readiness.rows} />
          : <HomeSection title={PARENT_COPY.progress}><p className="muted">{PARENT_COPY.noProgress}</p></HomeSection>}
      <HomeSection title={PARENT_COPY.documents}>
        <DocumentList label={`${PARENT_COPY.documents}, ${child.name}`} note={child.documents.invoices.length ? undefined : invoicing ? PARENT_COPY.noInvoice : PARENT_COPY.noInvoiceOff}>
          {child.documents.letter && <DocumentLink href={child.documents.letter} icon="file-text" title={PARENT_COPY.letter} line={PARENT_COPY.letterLine} newTab />}
          {child.documents.invoices.map(invoice => <DocumentLink key={invoice.paymentId} href={invoice.href} icon="receipt" title={invoice.label} line={invoice.date ?? undefined} newTab />)}
        </DocumentList>
      </HomeSection>
    </article>
  );
}

/**
 * The parent's page (plan 0109; issue #270): mobile first in the player look (the player shell, no admin sidebar), one block per linked child, the support line and Sign out.
 * With one child the child's name is the page heading; with more, each block has its own.
 * Issue #285: `invoicing` is the ZOHO_BOOKS_ENABLED switch, read on the server. Off, the empty documents line says FXP will send the invoices.
 */
export function ParentPage({ parentName, items, invoicing }: { parentName: string; items: ParentChildView[]; invoicing: boolean }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    location.assign("/login");
  }
  const signOutButton = <Button variant="secondary" size="small" disabled={busy} onClick={() => void signOut()}>{PARENT_COPY.signOut}</Button>;
  return (
    <PlayerShell name={parentName} card={false} actions={signOutButton} className="parent-page">
      <div className="fxp-stack">
        <HomeGreeting greeting={PARENT_COPY.title} name={items.length === 1 ? items[0].name : parentName} />
        <p className="muted">{PARENT_COPY.readOnly}</p>
        {items.length ? items.map(child => <ChildBlock key={child.id} child={child} heading={items.length > 1} invoicing={invoicing} />) : <p className="muted">{PARENT_COPY.noChild}</p>}
        <p className="muted">{PARENT_COPY.support}</p>
      </div>
    </PlayerShell>
  );
}
