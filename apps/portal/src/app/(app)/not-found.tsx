import type { Metadata } from "next";
import { NotFoundPanel } from "@fxp/design-system";

export const metadata: Metadata = { title: "Page not found · FutXPerform Portal" };

/** `notFound()` in a signed-in page renders here, inside the portal shell (plan 0087, decision 3). */
export default function NotFound() {
  return <NotFoundPanel />;
}
