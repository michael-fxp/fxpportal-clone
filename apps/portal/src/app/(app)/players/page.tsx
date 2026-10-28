import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The page moved to /approved-players (plan 0038). The old address stays as a permanent redirect so bookmarks keep working; the older
 * `?section=onboarding` link (plan 0033) goes to the onboarding form of Closers. Access is checked on the page it leads to.
 */
export default async function Players({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  permanentRedirect((await searchParams).section === "onboarding" ? "/closers/onboarding" : "/approved-players");
}
