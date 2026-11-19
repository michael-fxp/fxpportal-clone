import type { Metadata } from "next";

/**
 * The document title of a missing record (plan 0087, council round 4). Next only reads `metadata` from the root `not-found.tsx`, so a page that calls `notFound()` inside the
 * signed-in shell sets this title itself through `generateMetadata` when its record is missing.
 */
export const NOT_FOUND_TITLE = "Page not found · FUTXPERFORM Portal";
export const notFoundMetadata: Metadata = { title: NOT_FOUND_TITLE };
