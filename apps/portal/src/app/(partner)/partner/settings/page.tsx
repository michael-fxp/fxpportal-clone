import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerSettings } from "@/components/partner-settings";
import { partnerPage } from "@/server/partner-page";
import { refusePasswordInUrl } from "@/server/password-url";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings · Partner portal · FUTXPERFORM", robots: { index: false, follow: false } };

/** Issue #398: the partner's Settings: change password and sign out. Only a partner session reaches it (`partnerPage`). */
export default async function PartnerSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/partner/settings", searchParams);
  const { partner } = await partnerPage();
  if (!partner) redirect("/login");
  return <PartnerSettings />;
}
