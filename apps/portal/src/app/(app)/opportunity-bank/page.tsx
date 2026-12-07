import type { Metadata } from "next";
import { OpportunityBankPage } from "@/components/opportunity-bank-page";
import { db } from "@/server/db";
import { listBank } from "@/server/opportunity-bank";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunity Bank · FUTXPERFORM" };

/** Issue #462: the Opportunity Bank, admins and Recruitment staff (see `layout.tsx`). The server loads every row; the browser searches, filters and sorts them. */
export default async function OpportunityBank() {
  return <OpportunityBankPage rows={await listBank(await db())} />;
}
