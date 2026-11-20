import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { notFoundMetadata } from "@/lib/not-found";
import { CvReviewDetail } from "@/components/cv-review-detail";
import { session } from "@/server/auth";
import { readCvReview } from "@/server/cv";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { envValue } from "@/server/runtime-env";
import { safeUrl } from "@/lib/players";
import { CONTACT_ID } from "@/server/own-contact";

export const dynamic = "force-dynamic";

const loadReview = cache(async (id: string) => (CONTACT_ID.test(id) ? readCvReview(await db(), id) : undefined));

/** A contact with no CV record gets the not-found title (Next ignores `metadata` in a nested not-found.tsx). Admins only, as the page. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if ((await session())?.user.role !== "admin") return {};
  return (await loadReview((await params).id)) ? {} : notFoundMetadata;
}

/** One player's CV (plan 0075). Admins only. A contact with no record is the not-found page: the row is only made by the player's first choice. */
export default async function CvReviewPlayer({ params }: { params: Promise<{ id: string }> }) {
  const current = await session();
  if (current?.user.role !== "admin") redirect("/forbidden");
  const { id } = await params;
  const review = await loadReview(id);
  if (!review) notFound();
  // Issue #164: the CV Generator page (CV_GENERATOR_URL, https only); "" hides Open CV Generator.
  const generator = safeUrl(await envValue("CV_GENERATOR_URL").catch(() => undefined));
  return <CvReviewDetail review={review} now={Date.now()} generatorUrl={generator.startsWith("https://") ? generator : ""} generatorEnv={await appEnvironment()} />;
}
