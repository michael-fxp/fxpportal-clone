import type { Metadata } from "next";
import { OpportunitiesPage } from "@/components/opportunities-page";
import { db } from "@/server/db";
import { listOpportunities } from "@/server/journey-admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities log · FUTXPERFORM" };

/** The Opportunities log (issue #179). Admin only (see `layout.tsx`). */
export default async function Opportunities() { return <OpportunitiesPage initial={await listOpportunities(await db())} />; }
