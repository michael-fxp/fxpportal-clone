import type { Metadata } from "next";
import { ResultsPage } from "@/components/results-page";
import { db } from "@/server/db";
import { listResults } from "@/server/journey-admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Results · FUTXPERFORM" };

/** The Results list (issue #184). Admin only (see `layout.tsx`). */
export default async function Results() { return <ResultsPage initial={await listResults(await db())} />; }
