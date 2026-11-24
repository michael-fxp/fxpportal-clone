import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@fxp/design-system";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Market · FUTXPERFORM" };

/** Issue #229: the live player's Market tab, a placeholder until issue #230: the dates timeline, markets and club feedback. The tab shows only once the profile is live. */
export default async function PlayerMarket() {
  if ((await session())?.user.role !== "player") redirect("/");
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Market</h1>
      <Card><h2 className="section-title">Market</h2><p>Coming soon.</p></Card>
    </div>
  );
}
