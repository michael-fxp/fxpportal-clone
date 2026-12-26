import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert } from "@fxp/design-system";
import { ReferralsPage } from "@/components/referrals-page";
import { ReferrerPage } from "@/components/referrer-page";
import { readReferralQuery } from "@/lib/referral-admin";
import { db } from "@/server/db";
import { listReferrals, readReferrer } from "@/server/referral-list";
import { envValue } from "@/server/runtime-env";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Referrals · FUTXPERFORM" };

/** Issue #797: who referred whom, one page of the list at a time, or one referrer (`?referrer=`) with the actions. It needs no referral setting: it shows what is stored. */
export default async function Referrals({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await staffPage("referrals.manage");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila", database = await db(), now = Date.now(), accountId = params.get("referrer");
  const failed = () => { console.error(JSON.stringify({ event: "referrals_page_failed" })); return "failed" as const; };
  if (accountId) {
    const view = await readReferrer(database, accountId, now, zone).catch(failed);
    if (view === null) notFound();
    if (view !== "failed") return <ReferrerPage view={view} zone={zone} today={new Date(now + 14 * 3_600_000).toISOString().slice(0, 10)} />;
  } else {
    const query = readReferralQuery(params), list = await listReferrals(database, query, now).catch(failed);
    if (list !== "failed") return <ReferralsPage list={list} query={{ ...query, page: list.page }} zone={zone} />;
  }
  return <div className="admin-grid"><h1>Referrals</h1><Alert tone="error">The referrals could not be loaded. Try again.</Alert></div>;
}
