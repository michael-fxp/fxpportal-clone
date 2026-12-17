import type { Metadata } from "next";
import { OpportunityBankPage } from "@/components/opportunity-bank-page";
import { db } from "@/server/db";
import { listBank } from "@/server/opportunity-bank";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunity Bank · FUTXPERFORM" };

/**
 * Issue #462: the Opportunity Bank, admins and Recruitment staff only. The server loads every row; the browser searches, filters and sorts them.
 * The page checks access itself before it reads a row: Next.js renders a page even when its layout redirects, and the rows (pay included) then
 * went out in the redirect's body and the RSC payload to anyone, signed out included.
 */
export default async function OpportunityBank() {
  await staffPage("opportunities.manage");
  return <OpportunityBankPage rows={await listBank(await db())} />;
}
