"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Alert, Button, Dropdown, FormField, RecordDataTable, StatusBadge, Tabs } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import { euroText } from "@/lib/ghl-balance";
import { KIND_LABEL, REFERRAL_FILTERS, REFERRAL_PAGE_SIZES, REFERRAL_TABS, referralsHref, referrerHref } from "@/lib/referral-admin";
import type { PersonLink, ReferralFilter, ReferralList, ReferralQuery, ReferralRow, ReferralTab, RejectedRow } from "@/lib/referral-admin";
import { useRouter } from "@/lib/router";
import { SEARCH_CAP } from "@/lib/search-term";
import { NavLink } from "./nav-link";

const dash = <span className="muted">—</span>;
export const PersonName = ({ person }: { person: PersonLink }) => (person.contactId ? <NavLink href={`/players/${encodeURIComponent(person.contactId)}`}>{person.name}</NavLink> : <>{person.name}</>);

/** What every table of referrals shows about one friend. */
export const friendColumns = <T extends ReferralRow>(zone: string): DataTableColumn<T>[] => [
  { key: "friend", header: "Friend", className: "referral-wrap", render: row => <><PersonName person={row.friend} /><br /><span className="muted">Applied {playerDate(row.appliedAt, zone)}</span>{row.paidBy && <><br /><span className="muted">Paid by <PersonName person={row.paidBy} /></span></>}</> },
  { key: "window", header: "Window", className: "referral-wrap", render: row => row.window ?? dash },
  { key: "paid", header: "Paid on", render: row => (row.paidAt ? playerDate(row.paidAt, zone) : dash) },
  { key: "payee", header: "Payee", className: "referral-wrap", render: row => row.payee ?? dash },
  { key: "amount", header: "Amount", render: row => (row.amountMinor === null ? dash : euroText(row.amountMinor)) },
  { key: "kind", header: "Reward", render: row => (row.kind ? KIND_LABEL[row.kind] : dash) },
  { key: "status", header: "Status", render: row => <StatusBadge tone={row.status.tone}>{row.status.label}</StatusBadge> },
];

/**
 * Issue #797: every referral (admins only), the newest first: who referred whom, what it earned and where it stands. "Not counted" lists the applications that count for nobody, with the reason.
 * The filters are in the address and the server reads one page. Open shows one referrer, where the actions are.
 */
export function ReferralsPage({ list, query, zone }: { list: ReferralList; query: ReferralQuery; zone: string }) {
  const router = useRouter(), [loading, startLoading] = useTransition();
  const [search, setSearch] = useState(query.q), sent = useRef(query.q);
  const go = (patch: Partial<ReferralQuery>) => startLoading(() => router.replace(referralsHref({ ...query, page: 1, ...patch }), { scroll: false }));
  // Typing waits briefly, so each letter is not a read.
  useEffect(() => {
    if (search.trim() === sent.current) return;
    const timer = setTimeout(() => { sent.current = search.trim(); go({ q: sent.current }); }, 300);
    return () => clearTimeout(timer);
  });
  const table = {
    recordNoun: ["referral", "referrals"] as [string, string], stackOnMobile: true, loading, skeletonRows: 5, search, searchMaxLength: SEARCH_CAP, onSearchChange: setSearch, searchPlaceholder: "Search referrer or friend",
    toolbarStart: <Tabs tabs={[...REFERRAL_TABS]} active={query.tab} onChange={value => go({ tab: value as ReferralTab, show: "all" })} label="Referrals" id="referrals-tabs" />,
    page: query.page, pages: Math.max(1, Math.ceil(list.total / query.size)), total: list.total, onPageChange: (page: number) => go({ page }),
    pageSize: query.size, pageSizeOptions: REFERRAL_PAGE_SIZES, onPageSizeChange: (size: number) => go({ size }),
  };
  return (
    <div className="admin-grid">
      <h1>Referrals</h1>
      <p className="muted">Who referred whom, and what the referrer earned. The portal only records: it never sends, takes or refunds money.</p>
      {list.limited && <Alert tone="warning" title="Some referrals can be missing">This view checked the rewards of {list.limited.read} of {list.limited.of} referrers, those with the newest applications. Search for a name or email to find the others.</Alert>}
      {list.tab === "referrals" ? (
        <RecordDataTable<ReferralRow> {...table} label="Referrals" rows={list.rows} rowKey={row => row.applicationId}
          filters={<FormField label="Show"><Dropdown name="show" options={REFERRAL_FILTERS} value={query.show} onChange={value => go({ show: value as ReferralFilter })} /></FormField>} activeFilters={query.show === "all" ? 0 : 1}
          emptyMessage={query.q || query.show !== "all" ? "No referrals match. Clear the search or the filter." : "No referrals yet. They show here when a friend applies through a player's link."}
          renderSubRow={row => (row.note ? <p className="referral-note">{row.note}</p> : null)}
          columns={[
            { key: "referrer", header: "Referrer", className: "referral-wrap", render: row => <><PersonName person={row.referrer} />{row.open && <><br /><span className="muted">{row.open}</span></>}</> },
            ...friendColumns<ReferralRow>(zone),
          ]}
          rowActions={row => <Button type="button" variant="secondary" size="small" aria-label={`Open the referrals of ${row.referrer.name}`} onClick={() => router.push(referrerHref(row.referrer.accountId))}>Open</Button>} />
      ) : (
        <RecordDataTable<RejectedRow> {...table} label="Applications that do not count" recordNoun={["application", "applications"]} rows={list.rows} rowKey={row => row.applicationId}
          emptyMessage={query.q ? "No applications match this search." : "Every application through a link counts so far."}
          columns={[
            { key: "friend", header: "Friend", className: "referral-wrap", render: row => <PersonName person={row.friend} /> },
            { key: "applied", header: "Applied", render: row => playerDate(row.appliedAt, zone) },
            { key: "referrer", header: "Link of", className: "referral-wrap", render: row => (row.referrer ? <PersonName person={row.referrer} /> : <>Unknown code {row.code}</>) },
            { key: "reason", header: "Why it does not count", className: "referral-reason", render: row => row.reason },
          ]} />
      )}
    </div>
  );
}
