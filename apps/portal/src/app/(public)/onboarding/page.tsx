import { OnboardingForm } from "@/components/onboarding-form";
import { envValue } from "@/server/runtime-env";

// The Turnstile site key is read at request time (it is a runtime setting, not a build-time NEXT_PUBLIC value).
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  let siteKey: string | undefined;
  try { siteKey = await envValue("TURNSTILE_SITE_KEY"); } catch { console.error(JSON.stringify({ event: "env_decrypt_failed" })); }
  return <OnboardingForm siteKey={siteKey} />;
}
