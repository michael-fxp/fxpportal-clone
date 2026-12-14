import { Skeleton } from "@fxp/design-system";
import { can } from "@/lib/permissions";
import { sectionUser } from "@/server/app-gate";
import type { SectionGuard } from "@/server/app-gate";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { invoicePrefill } from "@/server/invoice-details";
import { upgradePrompt } from "@/server/upgrade-offers";
import { invoicingOn } from "@/server/zoho-books";
import { InvoiceDetailsScreen } from "./invoice-details-screen";
import { UpgradeOfferPrompt } from "./upgrade-offer-prompt";

/**
 * Issue #537 (PRD #535, decisions 3 and 11): the `(app)` layout's streamed server sections, each inside its own Suspense in the layout. Each runs the per-request guard
 * (`sectionUser`; a test passes its own `guard`) itself.
 */

/**
 * Issue #363: a One Window member's Two Window upgrade offer, for 3 days from the delivery of the final video: a banner with a countdown, and a pop-up once. Never while a
 * gate holds the pages. A failure shows nothing. Its fallback is empty: almost no player has an offer, so a reserved box would move every other page when it closes.
 */
export async function UpgradeSection({ guard = sectionUser }: { guard?: SectionGuard } = {}) {
  const user = await guard({ unlocked: true });
  if (!user || !can(user, "player.self")) return null;
  const upgrade = await upgradePrompt(await db(), user.id, Date.now()).catch(() => null);
  return upgrade ? <UpgradeOfferPrompt price={upgrade.price} closesAt={upgrade.closesAt} popup={upgrade.popup} /> : null;
}

/** Issue #176: the compulsory invoice details screen, with its prefill (issue #285: its copy follows the ZOHO_BOOKS_ENABLED switch; unset or unreadable is off). */
export async function InvoiceSection({ guard = sectionUser }: { guard?: SectionGuard } = {}) {
  const user = await guard();
  if (!user || !can(user, "player.self")) return null;
  const prefill = await invoicePrefill(await db(), user.id, ghlConfig);
  if (!prefill) return null;
  return <InvoiceDetailsScreen prefill={prefill} invoicing={await invoicingOn()} />;
}

/** The invoice details form's placeholder: its heading line and the form block. */
export const INVOICE_PLACEHOLDER = <div aria-busy="true"><Skeleton variant="line" height={28} width="60%" label="Loading your invoice details" /><Skeleton height={420} /></div>;
