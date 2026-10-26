import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/onboarding-form";
import { canOnboard } from "@/lib/hubs";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Onboarding Player for admins and closers (plan 0026). Admins also reach it from the Players tab. Other roles go to /forbidden; the onboarding API checks every request. */
export default async function Onboarding() {
  const current = await session();
  if (!current?.user || !canOnboard(current.user.role)) redirect("/forbidden");
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Enter the player&apos;s details and payment receipt. The submission goes to Player Approvals; the player is not added to Player Management until it is approved.</p><h1>Onboarding Player</h1></div>
      <OnboardingForm />
    </div>
  );
}
