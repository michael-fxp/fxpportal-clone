"use client";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Skeleton } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { ApprovalsPanelData, ApprovalsPanelView } from "@/server/approvals-panels";
import { CardRequestQueue } from "./card-request-queue";
import { PaymentReportView } from "./payment-report";
import { VatQueue } from "./vat-queue";

type State = { kind: "loading" } | { kind: "error"; text: string } | { kind: "ready"; data: ApprovalsPanelData };

/** The URL of one Approvals tab's data (`/api/approvals/panels`). */
export const panelUrl = (view: ApprovalsPanelView, month?: string) => `/api/approvals/panels?view=${view}${view === "report" && month ? `&month=${encodeURIComponent(month)}` : ""}`;

/**
 * Issue #540 (PRD #535, decision 7): one Approvals tab (Card requests, VAT, Monthly report) that reads its data when it mounts. `PanelTabs` with `lazy` mounts a tab the
 * first time it opens, so nothing is requested for a tab that is never opened. A fitted placeholder (the table card, or the report's header and stat row) holds its place.
 */
export function ApprovalsPanel({ view, month }: { view: ApprovalsPanelView; month?: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const load = useCallback(async () => {
    const response = await fetch(panelUrl(view, month), { cache: "no-store" }).catch(() => null);
    if (!response) return setState({ kind: "error", text: "We could not reach the server. Try again." });
    if (!response.ok) return setState({ kind: "error", text: await failureMessage(response, "This list could not be loaded. Try again.") });
    setState({ kind: "ready", data: await response.json() as ApprovalsPanelData });
  }, [view, month]);
  useEffect(() => { void load(); }, [load]);
  if (state.kind === "error") return <Alert tone="error">{state.text} <Button type="button" variant="secondary" size="small" onClick={() => { setState({ kind: "loading" }); void load(); }}>Try again</Button></Alert>;
  if (state.kind === "loading") return <PanelPlaceholder view={view} />;
  const { data } = state;
  if (data.view === "cards") return <CardRequestQueue rows={data.rows} now={data.now} />;
  if (data.view === "vat") return <VatQueue rows={data.rows} canDecide={data.canDecide} onChanged={load} />;
  return <PaymentReportView report={data.report} />;
}

/** The placeholder of a tab: the report's header, stat row and two panels, or a table card with its toolbar and 10 rows. */
export function PanelPlaceholder({ view }: { view: ApprovalsPanelView }) {
  const label = view === "report" ? "Loading the monthly report" : view === "vat" ? "Loading the VAT queue" : "Loading the card requests";
  if (view === "report") return <div className="admin-grid" aria-busy="true"><Skeleton variant="line" height={32} width="50%" label={label} /><Skeleton height={112} /><Skeleton height={220} /><Skeleton height={220} /></div>;
  return <div aria-busy="true"><Card className="users-table-card"><Skeleton height={40} label={label} /><Skeleton variant="table-rows" rows={10} columns={5} /></Card></div>;
}
