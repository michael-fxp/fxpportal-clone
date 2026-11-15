import { Suspense } from "react";
import type { Metadata } from "next";
import { ManualIndex } from "@/components/manual-index";
import { MANUALS } from "@/data/manual";

export const metadata: Metadata = { title: "User Manual" };

/** Admin only (see `layout.tsx`). Plans 0099 and 0101: the table of manuals; `?open=<id>` opens one in a modal. */
export default function Manual() {
  return <Suspense><ManualIndex manuals={MANUALS} /></Suspense>;
}
