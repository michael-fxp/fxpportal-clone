import type { Metadata } from "next";
import { Alert } from "@fxp/design-system";
import { CheckinsPage } from "@/components/checkins-page";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";
import { listCheckins } from "@/server/checkins";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Check-ins · FUTXPERFORM" };

/** Issue #265: every live player's check-ins, flagged first (see `layout.tsx` for access). A failed read shows an error. */
export default async function Checkins() {
  await staffPage("checkins.manage");
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  const rows = await listCheckins({ database: await db(), zone }).catch(() => { console.error(JSON.stringify({ event: "checkins_page_failed" })); return null; });
  if (!rows) return <div className="admin-grid"><h1>Check-ins</h1><Alert tone="error">The check-ins could not be loaded. Try again.</Alert></div>;
  return <CheckinsPage rows={rows} zone={zone} />;
}
