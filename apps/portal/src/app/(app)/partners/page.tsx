import type { Metadata } from "next";
import { PartnersPage } from "@/components/partners-page";
import { db } from "@/server/db";
import { importState, listPartners } from "@/server/partners";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Partners · FUTXPERFORM" };

/** The Partners list (issue #140). Admin only (see `layout.tsx`). */
export default async function Partners() {
  await staffPage("partners.manage");
  const database = await db();
  const [partners, imported] = await Promise.all([listPartners(database), importState(database)]);
  return <PartnersPage initial={partners} imported={imported} />;
}
