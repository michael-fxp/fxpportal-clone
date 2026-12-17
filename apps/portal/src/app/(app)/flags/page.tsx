import type { Metadata } from "next";
import { Alert } from "@fxp/design-system";
import { FlagsPage } from "@/components/flags-page";
import { listAdminFlags } from "@/server/admin-flags";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Flags · FUTXPERFORM" };

/** Issue #592 (R3.1 spec 7.3): the admin flags, open first, each with the player, what happened and when. A failed read shows an error. */
export default async function Flags() {
  await staffPage("flags.manage");
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  const flags = await listAdminFlags(await db()).catch(() => { console.error(JSON.stringify({ event: "flags_page_failed" })); return null; });
  if (!flags) return <div className="admin-grid"><h1>Flags</h1><Alert tone="error">The flags could not be loaded. Try again.</Alert></div>;
  return <FlagsPage open={flags.open} resolved={flags.resolved} zone={zone} />;
}
