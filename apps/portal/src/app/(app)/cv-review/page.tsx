import { redirect } from "next/navigation";
import { CvReviewPage } from "@/components/cv-review-page";
import { session } from "@/server/auth";
import { listCvQueue } from "@/server/cv";
import { db } from "@/server/db";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** The CV queue (plan 0075). Admins only; D1 only, so a GHL outage does not stop it. */
export default async function CvReview() {
  const current = await session();
  if (!current || !can(current.user, "cv.review")) redirect("/forbidden");
  return <CvReviewPage rows={await listCvQueue(await db())} now={Date.now()} />;
}
