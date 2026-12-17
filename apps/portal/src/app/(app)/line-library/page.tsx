import type { Metadata } from "next";
import { LineLibraryPage } from "@/components/line-library-page";
import { db } from "@/server/db";
import { listLines } from "@/server/line-library";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Line library · FUTXPERFORM" };

/** The Line library (issue #199). Admin only (see `layout.tsx`). */
export default async function LineLibrary() {
  await staffPage("lineLibrary.manage");
  return <LineLibraryPage initial={await listLines(await db())} />;
}
