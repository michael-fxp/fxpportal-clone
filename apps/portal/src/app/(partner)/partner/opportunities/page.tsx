import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerOpportunities } from "@/components/partner-opportunities";
import { partnerPage } from "@/server/partner-page";
import { partnerCountries, partnerSubmissions } from "@/server/partner-opportunities";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities · Partner portal · FUTXPERFORM", robots: { index: false, follow: false } };

/** Issue #268, slice C: the partner's opportunity form (their countries, or any when none are set) and the status of their own submissions. */
export default async function PartnerOpportunitiesPage() {
  const { user, env, partner } = await partnerPage();
  if (!partner) redirect("/login");
  const [countries, submissions] = await Promise.all([partnerCountries(env.DB, partner.id), partnerSubmissions(env.DB, partner.id)]);
  return <PartnerOpportunities name={user.name} countries={countries} submissions={submissions} />;
}
