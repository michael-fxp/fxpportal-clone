import type { Metadata } from "next";
import { OpportunitiesPage } from "@/components/opportunities-page";
import { db } from "@/server/db";
import { listOpportunities } from "@/server/journey-admin";
import { requestQueue } from "@/server/opportunity-requests";
import { staffPartnerSubmissions } from "@/server/partner-opportunities";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities log · FUTXPERFORM" };

/**
 * The Opportunities log (issue #179), admins and Recruitment staff (see `layout.tsx`). Issue #231: with the live players' request queue; a failed queue read shows an empty queue.
 * Issue #268: with the partners' submissions ("From partners"); a failed read shows none.
 * Issue #507: `?request=<id>` (the admins' new-request notice) highlights that request in the queue and scrolls to it.
 */
export default async function Opportunities({ searchParams }: { searchParams: Promise<{ request?: string | string[] }> }) {
  await staffPage("opportunities.manage");
  const { request } = await searchParams;
  const database = await db();
  const [queue, fromPartners] = await Promise.all([
    requestQueue(database).catch(() => { console.error(JSON.stringify({ event: "opportunity_queue_failed" })); return { requests: [], counts: {} }; }),
    staffPartnerSubmissions(database).catch(() => { console.error(JSON.stringify({ event: "partner_submissions_failed" })); return []; }),
  ]);
  return <OpportunitiesPage initial={await listOpportunities(database)} queue={queue} fromPartners={fromPartners} highlight={typeof request === "string" ? request : undefined} />;
}
