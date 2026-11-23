import type { Metadata } from "next";
import { WindowDatesPage } from "@/components/window-dates-page";
import { db } from "@/server/db";
import { listWindows } from "@/server/journey-admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Window Dates · FUTXPERFORM" };

/** Window Dates (issue #179). Admin only (see `layout.tsx`). */
export default async function WindowDates() { return <WindowDatesPage initial={await listWindows(await db())} />; }
