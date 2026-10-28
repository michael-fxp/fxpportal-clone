import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Onboarding moved to the onboarding form of Closers (plans 0033, 0050). Old links keep working, including a correction's `from`. */
export default async function Onboarding({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  redirect(from && /^[A-Za-z0-9-]{1,64}$/.test(from) ? `/closers/onboarding?from=${from}` : "/closers/onboarding");
}
