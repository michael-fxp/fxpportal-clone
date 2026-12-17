import type { Metadata } from "next";
import { PrivacyRequestsPage } from "@/components/privacy-requests-page";
import { db } from "@/server/db";
import { listDeletionRequests } from "@/server/privacy";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy requests · FUTXPERFORM" };

/** Issue #279: the players' deletion requests, open first. Admin only (see `layout.tsx`). */
export default async function PrivacyRequests() {
  await staffPage("privacy.requests");
  return <PrivacyRequestsPage rows={await listDeletionRequests(await db())} />;
}
