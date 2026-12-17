import type { Metadata } from "next";
import { ActivityLogPage } from "@/components/activity-log-page";
import { readFilters } from "@/lib/activity-log";
import { activityPage, actorOptions } from "@/server/activity-log";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity · FUTXPERFORM" };

/** Issue #275: every player's activity, newest first, filtered and paged. Admin only (see `layout.tsx`). The first page comes from here; the rest from GET /api/activity. */
export default async function Activity({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await staffPage("activity.view");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  const filters = readFilters(params), database = await db();
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  const [initial, actors] = await Promise.all([activityPage(database, filters, zone), actorOptions(database)]);
  return <ActivityLogPage initial={initial} filters={filters} actors={actors} zone={zone} />;
}
