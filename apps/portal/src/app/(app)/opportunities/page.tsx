import type { Metadata } from "next";
import { OpportunitiesPage } from "@/components/opportunities-page";
import { db } from "@/server/db";
import { listOpportunities } from "@/server/journey-admin";
import { requestQueue } from "@/server/opportunity-requests";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities log · FUTXPERFORM" };

/** The Opportunities log (issue #179), admins only (see `layout.tsx`). Issue #231: with the live players' request queue; a failed queue read shows an empty queue. */
export default async function Opportunities() {
  const database = await db();
  const queue = await requestQueue(database).catch(() => { console.error(JSON.stringify({ event: "opportunity_queue_failed" })); return { requests: [], counts: {} }; });
  return <OpportunitiesPage initial={await listOpportunities(database)} queue={queue} />;
}
