import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ParentPage } from "@/components/parent-page";
import { session } from "@/server/auth";
import { flowDeps } from "@/server/payment-flow-runtime";
import { parentView } from "@/server/parent-view";
import { invoicingOn } from "@/server/zoho-books";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your child's progress · FUTXPERFORM" };

/**
 * Plan 0109, Gap 5; issue #270: a parent's only page, read only, in the player look (no admin shell). Per linked child: the payments and their status (overdue included), the Window
 * ready score before the profile is live or the status stage after, and the Acceptance Letter and invoices to open. No payment actions, uploads, club feedback, messages, opportunity
 * requests or CV answers. The links are read on every request, so removing one removes access at the next request.
 */
export default async function Parent() {
  const current = await session({ allowParent: true });
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (!can(current.user, "parent.self")) redirect("/");
  const deps = await flowDeps();
  const children = await parentView(deps, current.user.id);
  // Issue #285: the empty invoice line follows the ZOHO_BOOKS_ENABLED switch (unset or unreadable is off).
  return <ParentPage parentName={current.user.name} items={children} invoicing={await invoicingOn()} />;
}
