import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ManualIndex } from "@/components/manual-index";
import { MANUALS, manualById } from "@/data/manual";
import { staffPage } from "@/server/staff-page";

export const metadata: Metadata = { title: "User Manual" };

/** Admin only (see `layout.tsx`). Plans 0099, 0101 and 0103: the table of manuals. An old `?open=<id>` link goes to `/manual/<id>`; an unknown id shows the table. */
export default async function Manual({ searchParams }: { searchParams: Promise<{ open?: string | string[] }> }) {
  await staffPage("manual.view");
  const open = (await searchParams).open, manual = manualById(typeof open === "string" ? open : undefined);
  if (manual) redirect(`/manual/${encodeURIComponent(manual.id)}`);
  return <ManualIndex manuals={MANUALS} />;
}
