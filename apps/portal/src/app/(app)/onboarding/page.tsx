import { redirect } from "next/navigation";

/** The public form is gone (plan 0022). Old links land on the admin entry; the (app) layout sends signed-out visitors to sign in first. */
export default function OnboardingRedirect() {
  redirect("/players?section=onboarding");
}
