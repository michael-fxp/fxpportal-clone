import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@fxp/design-system";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opportunities · FUTXPERFORM" };

/** Issue #229: the live player's Opportunities tab, a placeholder until issue #231: the opportunities that fit you. The tab shows only once the profile is live. */
export default async function PlayerOpportunities() {
  if ((await session())?.user.role !== "player") redirect("/");
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Opportunities</h1>
      <Card><h2 className="section-title">Opportunities</h2><p>Coming soon.</p></Card>
    </div>
  );
}
