"use client";
import { Card, Divider, ManualSteps } from "@fxp/design-system";
import type { Manual } from "@/data/manual/types";
import { useCrumbTitle } from "./crumb-title";

/** One manual on its own page (plan 0103): the title and the summary at the top of the card, then the steps. A click on a screenshot opens it in a modal. */
export function ManualPage({ manual }: { manual: Manual }) {
  useCrumbTitle(manual.title);
  return (
    <div className="admin-grid">
      <Card>
        <h1 className="manual-title">{manual.title}</h1>
        <p className="manual-lede">{manual.summary} Last checked: {manual.lastChecked}.</p>
        <Divider />
        <ManualSteps steps={manual.sections} />
      </Card>
    </div>
  );
}
