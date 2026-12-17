import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ManualPage } from "@/components/manual-page";
import { manualById } from "@/data/manual";
import { notFoundMetadata } from "@/lib/not-found";
import { staffPage } from "@/server/staff-page";

/** The title of the manual, or the not-found title for an unknown id. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const manual = manualById((await params).id);
  return manual ? { title: manual.title } : notFoundMetadata;
}

/** Plan 0103: one manual on its own page. Admin only (see `../layout.tsx`). An unknown id is the not-found page. */
export default async function ManualById({ params }: { params: Promise<{ id: string }> }) {
  await staffPage("manual.view");
  const manual = manualById((await params).id);
  if (!manual) notFound();
  return <ManualPage manual={manual} />;
}
