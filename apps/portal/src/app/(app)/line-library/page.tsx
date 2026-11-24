import type { Metadata } from "next";
import { LineLibraryPage } from "@/components/line-library-page";
import { db } from "@/server/db";
import { listLines } from "@/server/line-library";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Line library · FUTXPERFORM" };

/** The Line library (issue #199). Admin only (see `layout.tsx`). */
export default async function LineLibrary() { return <LineLibraryPage initial={await listLines(await db())} />; }
