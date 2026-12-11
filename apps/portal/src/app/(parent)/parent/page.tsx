import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ParentPage } from "@/components/parent-page";
import { session } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { parentActions, parentPaymentScreen, parentView } from "@/server/parent-view";
import { PaymentScreenView } from "@/components/payment-screen";
import { parentPaymentTarget } from "@/lib/payment-target";
import { invoicingOn } from "@/server/zoho-books";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your child's progress · FUTXPERFORM" };

/**
 * Plan 0109, Gap 5; issue #270: a parent's only page, read only, in the player look (no admin shell). Per linked child: the payments and their status (overdue included), the Window
 * ready score before the profile is live or the status stage after, and the Acceptance Letter and invoices to open. No payment actions, uploads, club feedback, messages, opportunity
 * requests or CV answers. The links are read on every request, so removing one removes access at the next request.
 * Issue #502 (PR B): the one exception. While a linked child's new-flow plan is unpaid (and the plan names this parent), the parent sees the player's own payment screen for that child
 * (amount, bank details, reference, proof upload) and can send the proof. From Proof uploaded on, and for a migrated child, the block is read only as before. A failed read shows it read only.
 */
export default async function Parent() {
  const current = await session({ allowParent: true });
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (!can(current.user, "parent.self")) redirect("/");
  const deps = await flowDeps();
  const children = await parentView(deps, current.user.id);
  const screens = await Promise.all(children.map(async child => {
    const screen = await parentPaymentScreen(deps, current.user, child.id).catch(() => { console.error(JSON.stringify({ event: "parent_payment_screen_failed" })); return null; });
    return [child.id, screen ? <PaymentScreenView screen={screen} parent={parentPaymentTarget(child.id)} /> : null, screen ? parentActions(screen) : null] as const;
  }));
  const pay = Object.fromEntries(screens.filter(([, node]) => node).map(([id, node]) => [id, node]));
  // QA check 1 and the owner decision (11 Dec 2026): the line names only the actions open to this parent now (pay; with it, the Terms and the date; QA F1, the Terms alone).
  const open = screens.map(([, , actions]) => actions).filter(actions => !!actions);
  const actions = { pay: open.some(item => item.pay), terms: open.some(item => item.terms) || children.some(child => child.termsOpen), pick: open.some(item => item.pick) };
  // Issue #285: the empty invoice line follows the ZOHO_BOOKS_ENABLED switch (unset or unreadable is off).
  return <ParentPage parentName={current.user.name} items={children} invoicing={await invoicingOn()} pay={pay} actions={actions} />;
}
