"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, DashboardHeader, DataTable, EmptyState, Icon, Panel, StatCard, StatGrid, StatusBadge } from "@fxp/design-system";
import { CloserTabs } from "@/components/closer-tabs";
import { failureMessage } from "@/lib/http";
import { RECENT_REGISTRATIONS, REGISTRATION_LABEL, REGISTRATION_TONE, dashboardCards, formatMoney, submittedDate } from "@/lib/closers";
import type { CloserListing, CloserPlayerRow } from "@/lib/closers";
import { usePageFocus } from "@/hooks/use-page-focus";

const dash = <span className="muted">—</span>;

/** Title, subtitle and the Onboard player button (it goes to the form, which has no tab of its own). */
export function CloserDashboardHeader() {
  return (
    <DashboardHeader title="Closer Dashboard" subtitle="Player registrations, approvals and payment tracking."
      aside={<Link className="btn" href="/closers/onboarding"><Icon name="plus" size={18} /> Onboard player</Link>} />
  );
}

/** Registrations, Pending Approval, Approved and Needs Changes. The figures show a dash until the listing has loaded. */
export function RegistrationStats({ counts }: { counts?: CloserListing["counts"] }) {
  return <StatGrid columns={4}>{dashboardCards(counts).map(card => <StatCard key={card.title} {...card} />)}</StatGrid>;
}

/** The latest registrations in a compact table, with View all to My Players. */
export function RecentRegistrations({ rows, loading, error, onRetry }: { rows?: CloserPlayerRow[]; loading: boolean; error: string; onRetry: () => void }) {
  return (
    <Panel title="Recent Registrations" action={<Link className="btn btn-text btn-sm" href="/closers/players">View all</Link>}>
      {error ? <div role="alert">{error} <Button type="button" variant="text" size="small" onClick={onRetry}>Try again</Button></div>
        : !rows ? (loading ? <p className="muted" role="status">Loading registrations…</p> : null)
        : !rows.length ? <EmptyState>No registrations yet.</EmptyState>
        : (
          <DataTable>
            <thead><tr><th scope="col">Player name</th><th scope="col">Program</th><th scope="col">Total price</th><th scope="col">Registration</th><th scope="col">Submitted</th></tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id}>
                  <td><Link className="link" href={`/closers/${row.id}`}><strong>{row.playerName || row.playerEmail}</strong></Link></td>
                  <td>{row.program || dash}</td>
                  <td>{formatMoney(row.totalPrice, row.currency) ?? dash}</td>
                  <td><StatusBadge tone={REGISTRATION_TONE[row.status]}>{REGISTRATION_LABEL[row.status]}</StatusBadge></td>
                  <td>{submittedDate(row.submittedAt)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
    </Panel>
  );
}

/**
 * Closer Dashboard (plans 0031, 0050): four counts and the latest registrations, from the same listing as My Players (`pageSize=5` for the rows).
 * A closer sees their own figures, an admin everyone's.
 */
export function CloserDashboard() {
  const focusRevision = usePageFocus();
  const [data, setData] = useState<CloserListing | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const response = await fetch(`/api/closers/players?${new URLSearchParams({ tab: "all", page: "1", pageSize: String(RECENT_REGISTRATIONS) })}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "Registrations could not be loaded."));
        const result = await response.json() as CloserListing;
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Registrations could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [retry, focusRevision]);

  return (
    <div className="admin-grid">
      <CloserDashboardHeader />
      <CloserTabs active="dashboard" />
      <RegistrationStats counts={data?.counts} />
      <RecentRegistrations rows={data?.rows} loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} />
    </div>
  );
}
