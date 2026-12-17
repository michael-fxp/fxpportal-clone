import type { Metadata } from "next";
import { WindowDatesPage } from "@/components/window-dates-page";
import { ALL_LEAGUES } from "@/lib/window-dates";
import { db } from "@/server/db";
import { countryRegions, listWindows } from "@/server/journey-admin";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Window Dates · FUTXPERFORM" };

/** Window Dates (issue #179) and the region of each of its countries (issue #201). Admin only (see `layout.tsx`). */
export default async function WindowDates() {
  await staffPage("windowDates.manage");
  const database = await db(), [rows, mapping] = await Promise.all([listWindows(database), countryRegions(database)]);
  const countries = [...new Set(rows.map(row => row.country).filter(country => country !== ALL_LEAGUES))].map(country => ({ country, region: mapping(country) }));
  return <WindowDatesPage initial={rows} regions={countries} />;
}
