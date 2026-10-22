import type { Metadata } from "next";
import { PublicLayout } from "@fxp/design-system";

// Signed-out pages: no session check, no sidebar, never indexed.
export const metadata: Metadata = { title: "Player Onboarding | FutXPerform", robots: { index: false, follow: false } };

export default function PublicGroupLayout({ children }: { children: React.ReactNode }) {
  return <PublicLayout>{children}</PublicLayout>;
}
