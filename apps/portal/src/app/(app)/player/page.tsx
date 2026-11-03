import { redirect } from "next/navigation";
import { Card } from "@fxp/design-system";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * The player's landing page (plan 0067, from the design of plan 0059): plain text for now. Only the player role stays here; anyone else is sent to their own home.
 * The Player Profile & Onboarding Form is a separate plan.
 */
export default async function PlayerHome() {
  const current = await session();
  if (current?.user.role !== "player") redirect("/");
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Player Portal</p><h1>Welcome, {current.user.name.split(/\s+/)[0]}</h1></div>
      <Card>
        <h2 className="section-title">Your account is active</h2>
        <p>You are signed in to the FutXPerform Player Portal. Your profile and program steps will appear here soon. If you need anything in the meantime, contact the FutXPerform team using the details in your Welcome guide.</p>
      </Card>
    </div>
  );
}
