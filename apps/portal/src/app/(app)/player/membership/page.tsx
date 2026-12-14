import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert, Card } from "@fxp/design-system";
import { MembershipPageView } from "@/components/membership-page";
import { MEMBERSHIP_COPY } from "@/lib/membership";
import { session } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { membershipState } from "@/server/membership";
import { invoicingOn } from "@/server/zoho-books";
import { can } from "@/lib/permissions";
import { pageHeld } from "@/server/app-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membership · FUTXPERFORM" };

/**
 * Issue #233 (Premium Directions screen 12): the paid player's Membership page, opened from Me. Players only. A new-flow player without funds received goes to Home (the
 * payment gate of the (app) layout covers the rest); an old-flow player or one with no plan sees that the membership is being set up. The plan is the session's own.
 * A failed read shows an error, never another player's data.
 */
export default async function PlayerMembership() {
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const current = await session();
  if (!current || !can(current.user, "player.self")) redirect("/");
  const state = await membershipState(await flowDeps(), current.user).catch(() => { console.error(JSON.stringify({ event: "membership_failed" })); return null; });
  if (state?.kind === "unpaid") redirect("/player/home");
  // Issue #285: the empty invoice line follows the ZOHO_BOOKS_ENABLED switch (unset or unreadable is off).
  if (state?.kind === "member") return <MembershipPageView view={state.view} invoicing={await invoicingOn()} />;
  return (
    <div className="admin-grid">
      <h1 className="sr-only">{MEMBERSHIP_COPY.title}</h1>
      {!state ? <Alert tone="error">{MEMBERSHIP_COPY.failed}</Alert> : (
        <Card>
          <h2 className="section-title">{MEMBERSHIP_COPY.settingUp}</h2>
          <p>{MEMBERSHIP_COPY.settingUpLine}</p>
        </Card>
      )}
    </div>
  );
}
