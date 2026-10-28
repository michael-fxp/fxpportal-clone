"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, DashboardHeader, FormField, RecordDataTable, Select, StatusBadge, Tabs } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { CloserTabs } from "@/components/closer-tabs";
import { failureMessage } from "@/lib/http";
import { CLOSER_TABS, REGISTRATION_LABEL, REGISTRATION_TONE, formatMoney, submittedDate } from "@/lib/closers";
import type { CloserListing, CloserPlayerRow, CloserTab } from "@/lib/closers";
import { usePageFocus } from "@/hooks/use-page-focus";

const PAGE_SIZES = [25, 50, 100] as const;
const emptyListing = (isAdmin: boolean): CloserListing => ({ rows: [], total: 0, page: 1, pageSize: 25, counts: { all: 0, pending: 0, approved: 0, outstanding: 0, changesRequested: 0 }, closers: [], isAdmin });
const NOT_TRACKED = <span className="muted" title="Not tracked yet">Not tracked yet</span>;
const dash = <span className="muted">—</span>;

function columns(isAdmin: boolean): DataTableColumn<CloserPlayerRow>[] {
  return [
    { key: "name", header: "Player name", render: row => <Link className="link" href={`/closers/${row.id}`}><strong>{row.playerName || row.playerEmail}</strong></Link> },
    ...(isAdmin ? [{ key: "closer", header: "Closer", render: (row: CloserPlayerRow) => row.closerName || dash }] : []),
    { key: "program", header: "Program", render: row => row.program || dash },
    { key: "total", header: "Total price", render: row => formatMoney(row.totalPrice, row.currency) ?? dash },
    { key: "paid", header: "Amount paid", render: row => formatMoney(row.amountPaid, row.currency) ?? dash },
    { key: "balance", header: "Remaining balance", render: row => (row.remaining === null ? dash : formatMoney(row.remaining, row.currency)) },
    { key: "next", header: "Next payment due", render: () => NOT_TRACKED },
    { key: "status", header: "Registration", render: row => <StatusBadge tone={REGISTRATION_TONE[row.status]}>{REGISTRATION_LABEL[row.status]}</StatusBadge> },
    { key: "invoice", header: "Invoice", render: () => NOT_TRACKED },
    { key: "submitted", header: "Submitted", render: row => submittedDate(row.submittedAt) },
    { key: "actions", header: "Actions", render: row => (
      <span className="actions">
        <Link className="btn btn-outline btn-sm" href={`/closers/${row.id}`} aria-label={`View ${row.playerName || row.playerEmail}`}>View</Link>
        {row.status === "changes_requested" && !isAdmin && <Link className="btn btn-sm" href={`/closers/onboarding?from=${row.id}`} aria-label={`Edit and resubmit ${row.playerName || row.playerEmail}`}>Edit</Link>}
      </span>
    ) },
  ];
}

/**
 * My Players (plans 0031, 0050): a closer's players with approval status and balance, by tab. Admins see every closer's players and can filter by closer.
 * `initialTab` is the tab from the address (`?tab=`), already validated by the page; `admin` is known from the session so the first paint has the admin's columns.
 */
export function CloserPlayers({ initialTab = "all", admin = false }: { initialTab?: CloserTab; admin?: boolean }) {
  const focusRevision = usePageFocus(), router = useRouter();
  const [tab, setTab] = useState<CloserTab>(initialTab), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [search, setSearch] = useState(""), [q, setQ] = useState(""), [closer, setCloser] = useState("");
  const [data, setData] = useState<CloserListing>(() => emptyListing(admin)), [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);

  useEffect(() => { const timer = setTimeout(() => { setQ(search); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ tab, page: String(page), pageSize: String(pageSize) });
        if (q) params.set("q", q);
        if (closer) params.set("closer", closer);
        const response = await fetch(`/api/closers/players?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "Players could not be loaded."));
        const result = await response.json() as CloserListing;
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Players could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [tab, page, pageSize, q, closer, retry, focusRevision]);

  const tabs = [...CLOSER_TABS.map(item => ({ value: item.value, label: `${item.label} (${data.counts[item.value]})` })), { value: "commissions", label: "Commissions", disabled: true, hint: "Soon" }];
  const emptyMessage = q ? "No players match this search." : tab === "all" ? "No players yet. Add a new player after your next sale." : `No ${CLOSER_TABS.find(item => item.value === tab)?.label.toLowerCase()}.`;
  return (
    <div className="admin-grid">
      <DashboardHeader title="My Players" subtitle={data.isAdmin ? "Every closer’s submissions, approvals and balances." : "All submissions assigned to your account."} />
      <CloserTabs active="players" />
      <Card className="users-table-card">
        <RecordDataTable label="Closer players" toolbarStart={<Tabs tabs={tabs} active={tab} onChange={value => { setTab(value as CloserTab); setPage(1); }} label="Player view" id="closer-tabs" />}
          columns={columns(data.isAdmin)} rows={data.rows} rowKey={row => row.id}
          onAdd={() => router.push("/closers/onboarding")} addLabel="Onboard player"
          search={search} onSearchChange={setSearch} searchPlaceholder="Search name, email or program"
          filters={data.isAdmin ? <FormField label="Closer"><Select value={closer} onChange={event => { setCloser(event.target.value); setPage(1); }}><option value="">All closers</option>{data.closers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></FormField> : undefined}
          activeFilters={closer ? 1 : 0}
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["player", "players"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={emptyMessage} />
      </Card>
      <p className="muted">Amount paid is the latest payment as entered on the form, not yet verified. Installments, due dates, invoices and commissions are not tracked yet.</p>
    </div>
  );
}
