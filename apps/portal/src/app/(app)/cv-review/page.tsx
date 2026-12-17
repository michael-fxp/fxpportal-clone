import { CvReviewPage } from "@/components/cv-review-page";
import { listCvQueue } from "@/server/cv";
import { db } from "@/server/db";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** The CV queue (plan 0075). Admins only; D1 only, so a GHL outage does not stop it. */
export default async function CvReview() {
  await staffPage("cv.review");
  return <CvReviewPage rows={await listCvQueue(await db())} now={Date.now()} />;
}
