import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert, Card, PropertyList, PropertyRow, PublicLayout, buttonClass } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import { TERMS_PATH } from "@/lib/payment-plan";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { agreementView } from "@/server/payment-flow";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your Player Agreement · FUTXPERFORM" };

/**
 * Issue #225: the player's own Player Agreement, the link in the Acceptance Letter's small print. It is their letter (the stored PDF) with the Terms of Service version that letter
 * points to. Outside the (app) group, so a player who has not paid yet (the payment gate) can open it too. Jaden's per-player agreement PDF can be added here later.
 */
export default async function PlayerAgreement() {
  const current = await session();
  if (!current?.user || current.user.status === "disabled") redirect("/login?next=/player/agreement");
  if (!can(current.user, "player.self")) redirect("/");
  const view = await agreementView(await db(), current.user.id).catch(() => null);
  return (
    <PublicLayout brandLabel="Player Agreement" brandHref="/player/home" playerTheme>
      <Card className="terms-card">
        <h1 className="ds-display">Your Player Agreement</h1>
        <p>Your Player Agreement is your Acceptance Letter together with the FUTXPERFORM Terms of Service. By making your payment you agree to both.</p>
        {view ? (
          <>
            <PropertyList aria-label="Your Player Agreement" labelWidth={180}>
              <PropertyRow label="Acceptance Letter">{view.letterRef ?? "Not issued yet"}</PropertyRow>
              <PropertyRow label="Issued on">{view.issuedOn ? playerDate(view.issuedOn) : "Not issued yet"}</PropertyRow>
              <PropertyRow label="Terms of Service">{`Version ${view.termsVersion}`}</PropertyRow>
              <PropertyRow label="Accepted">{view.acceptedAt ? `${playerDate(view.acceptedAt.slice(0, 10))}${view.acceptedVersion ? ` (version ${view.acceptedVersion})` : ""}` : "When you send your payment"}</PropertyRow>
            </PropertyList>
            <div className="fxp-row">
              {view.letterStored && <a className={buttonClass({ variant: "primary", size: "small" })} href="/api/player/letter" target="_blank" rel="noopener">Open your Acceptance Letter (PDF)</a>}
              <a className={buttonClass({ variant: "secondary", size: "small" })} href={TERMS_PATH}>Read the Terms of Service</a>
              <a className={buttonClass({ variant: "clear", size: "small" })} href="/player/home">Back to your portal</a>
            </div>
          </>
        ) : <Alert tone="info">Your Acceptance Letter is not ready yet. It arrives by email after your strategy call.</Alert>}
      </Card>
    </PublicLayout>
  );
}
