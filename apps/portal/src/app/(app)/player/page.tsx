import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The old wizard address (issue #143): the wizard is on the player's Home now. Keeps `?step=` and `?tab=` so links in emails and notifications still open the right step. */
export default async function PlayerWizardRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") query.set(key, value);
  const rest = query.toString();
  redirect(`/player/home${rest ? `?${rest}` : ""}`);
}
