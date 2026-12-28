import type { Metadata } from "next";
import { OpportunitiesPage } from "@/components/opportunities-page";
import { opportunityTab, readQueueFilters } from "@/lib/opportunity-request-queue";
import { db } from "@/server/db";
import { listOpportunities } from "@/server/journey-admin";
import { requestQueuePage } from "@/server/opportunity-request-queue";
import { requestCounts } from "@/server/opportunity-requests";
import { opportunityWork } from "@/server/opportunity-work";
import { staffPartnerSubmissions } from "@/server/partner-opportunities";
import { envValue } from "@/server/runtime-env";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities · FUTXPERFORM" };

/** The value a failed read leaves, with its event in the log. */
const orElse = <T,>(event: string, value: T) => () => { console.error(JSON.stringify({ event })); return value; };

/**
 * Opportunities, admins and Recruitment staff (see `layout.tsx`): the Opportunities log (issue #179), Player requests (issues #231 and #862) and From partners (issue #268), one tab
 * each. The requests are read here only when the address opens their tab; else the tab reads its first page when it opens. Each read fails on its own.
 */
export default async function Opportunities({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await staffPage("opportunities.manage");
  const query = await searchParams, params = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => typeof value === "string" ? [[key, value]] : []));
  const [database, zone] = await Promise.all([db(), envValue("BUSINESS_TIME_ZONE").catch(() => undefined)]);
  const [rows, counts, work, queue, fromPartners] = await Promise.all([
    listOpportunities(database),
    requestCounts(database).catch(orElse("opportunity_request_counts_failed", {})),
    opportunityWork(database).catch(orElse("opportunity_work_failed", null)),
    opportunityTab(params) === "requests" ? requestQueuePage({ database, zone: zone || undefined }, readQueueFilters(params)).catch(orElse("opportunity_queue_failed", null)) : null,
    staffPartnerSubmissions(database).catch(orElse("partner_submissions_failed", [])),
  ]);
  return <OpportunitiesPage initial={rows} counts={counts} work={work} queue={queue} fromPartners={fromPartners} />;
}
