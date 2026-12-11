"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { ActionStack, Alert, Button, Checkbox, DocumentLink, DocumentList, HomeGreeting, HomeSection, PlayerShell, ReadinessPanel, StatusBadge, StatusCard } from "@fxp/design-system";
import { PARENT_COPY, parentOpenLine } from "@/lib/parent-view";
import type { ParentActions, ParentChildView } from "@/lib/parent-view";
import { INVOICE_TERMS_REQUIRED, INVOICE_TERMS_TEXT } from "@/lib/invoice";
import { TERMS_PATH, TERMS_VERSION } from "@/lib/payment-plan";
import { parentTermsPath } from "@/lib/payment-target";

/** QA F1: the parent's Terms of Service tick for a child whose payment matched before any proof (the player's invoice-step tick, words and link). Reloads on success. */
function ParentTermsForm({ childId }: { childId: string }) {
  const [ticked, setTicked] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function agree() {
    if (!ticked) { setError(INVOICE_TERMS_REQUIRED); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch(parentTermsPath(childId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ terms: TERMS_VERSION }) });
      if (response.ok) { location.reload(); return; }
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error || "Your answer could not be saved. Try again.");
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    setBusy(false);
  }
  return (
    <HomeSection title={PARENT_COPY.termsTitle}>
      <div className="fxp-stack">
        <p>{PARENT_COPY.termsLine}</p>
        <Checkbox name="terms" checked={ticked} aria-invalid={error === INVOICE_TERMS_REQUIRED ? true : undefined}
          label={<>{INVOICE_TERMS_TEXT.slice(0, INVOICE_TERMS_TEXT.indexOf("Terms of Service"))}<a href={TERMS_PATH} target="_blank" rel="noopener noreferrer">Terms of Service</a>.</>}
          onChange={event => { setTicked(event.target.checked); setError(""); }} />
        <ActionStack notice={error ? <Alert tone="error" title="Not saved">{error}</Alert> : undefined}>
          <div><Button type="button" loading={busy} onClick={() => void agree()}>Agree</Button></div>
        </ActionStack>
      </div>
    </HomeSection>
  );
}

/**
 * One linked child (issue #270): payments with the overdue state, the Window ready score before the profile is live or the status stage after, then the documents. Read only.
 * Issue #502 (PR B): while the child's new-flow plan is unpaid, `pay` is the player's own payment screen (rendered on the server for this child) in place of the payment line.
 */
function ChildBlock({ child, heading, invoicing, pay }: { child: ParentChildView; heading: boolean; invoicing: boolean; pay?: ReactNode }) {
  return (
    <article className="ds-home parent-page__child" aria-label={child.name}>
      {heading && <h2 className="ds-home-section__title">{child.name}</h2>}
      {pay ? <section className="parent-page__pay" aria-label={PARENT_COPY.payments}>{pay}</section> : <HomeSection title={PARENT_COPY.payments}>
        {child.payment ? (
          <div className="fxp-stack">
            <p><StatusBadge tone={child.payment.tone} icon={child.payment.overdue ? "warning" : undefined}>{child.payment.label}</StatusBadge></p>
            {child.payment.detail && <p>{child.payment.detail}</p>}
            {child.agreed && <p className="muted">{child.agreed}</p>}
            {child.payment.overdue && <Alert tone="error" title="Payment overdue">{child.payment.overdue}</Alert>}
          </div>
        ) : <p className="muted">{PARENT_COPY.noPlan}</p>}
      </HomeSection>}
      {!pay && child.termsOpen && <ParentTermsForm childId={child.id} />}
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
 * Issue #502 (PR B): `pay` holds the payment screen of each child with an unpaid plan (by child id); every other child stays read only. `actions` (QA check 1, owner decision
 * 11 Dec 2026): what the parent can do now over every child (pay, and with the proof accept the Terms or pick the date); the line names only those, else the page is read only.
 */
export function ParentPage({ parentName, items, invoicing, pay = {}, actions = null }: { parentName: string; items: ParentChildView[]; invoicing: boolean; pay?: Record<string, ReactNode>; actions?: ParentActions | null }) {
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
        <p className="muted">{parentOpenLine(actions)}</p>
        {items.length ? items.map(child => <ChildBlock key={child.id} child={child} heading={items.length > 1} invoicing={invoicing} pay={pay[child.id]} />) : <p className="muted">{PARENT_COPY.noChild}</p>}
        <p className="muted">{PARENT_COPY.support}</p>
      </div>
    </PlayerShell>
  );
}
