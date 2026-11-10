import type { Metadata } from "next";
import { notFoundMetadata } from "@/lib/not-found";
import { NotFoundPanel, PublicLayout } from "@fxp/design-system";

export const metadata: Metadata = notFoundMetadata;

/** Every address that matches no page (plan 0087, decision 3): the branded not-found page, outside the signed-in shell. */
export default function NotFound() {
  return <PublicLayout brandLabel="Portal" brandHref="/"><NotFoundPanel backHref="/" backLabel="Back to the portal" /></PublicLayout>;
}
