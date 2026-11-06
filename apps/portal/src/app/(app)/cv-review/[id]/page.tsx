import { notFound, redirect } from "next/navigation";
import { CvReviewDetail } from "@/components/cv-review-detail";
import { session } from "@/server/auth";
import { readCvReview } from "@/server/cv";
import { db } from "@/server/db";
import { CONTACT_ID } from "@/server/own-contact";

export const dynamic = "force-dynamic";

/** One player's CV (plan 0075). Admins only. A contact with no record is the not-found page: the row is only made by the player's first choice. */
export default async function CvReviewPlayer({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  const { id } = await params;
  const review = CONTACT_ID.test(id) ? await readCvReview(await db(), id) : undefined;
  if (!review) notFound();
  return <CvReviewDetail review={review} now={Date.now()} />;
}
