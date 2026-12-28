"use client";
import { useEffect, useRef, useState } from "react";
import { ActionMenu, Alert, Button, ChipToggleGroup, Dropdown, FormField, RecordDataTable, SegmentedControl, StatusBadge, ToneChip, useToast } from "@fxp/design-system";
import type { ActionMenuEntry, DataTableColumn } from "@fxp/design-system";
import { shortDate } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { MISMATCH_PAUSE_AT } from "@/lib/opportunities";
import { QUEUE_SIZES, REQUEST_SOURCES, SOURCE_LABEL, STAGE_OPTIONS, playerLevelLabel, playerRequestsHref, queueParams, waitingLate, waitingText } from "@/lib/opportunity-request-queue";
import type { QueueFilters, QueueView, RequestSource } from "@/lib/opportunity-request-queue";
import { STAGE_LABEL } from "@/lib/opportunity-responses";
import { countryName } from "@/lib/payment-plan";
import { useRouter } from "@/lib/router";
import { SEARCH_CAP } from "@/lib/search-term";
import type { QueueRow, RequestQueuePage } from "@/server/opportunity-request-queue";
import { MATCHED_CHIP, OpportunityStateBadge } from "./opportunity-request-parts";
import { ACTION_LABEL, actionsFor, answerBy, requestTone, useRequestActions } from "./opportunity-request-actions";

const VIEWS = [{ value: "action", label: "Needs action" }, { value: "all", label: "All" }] as const satisfies readonly { value: QueueView; label: string }[];
const EMPTY: RequestQueuePage = { rows: [], total: 0, page: 1, pages: 1, size: QUEUE_SIZES[0], countries: [], now: "" };
/** Typing in the search waits this long before the list is read again. */
const SEARCH_DELAY_MS = 250;

/** The columns of the table. `now` is the server's clock, so the page and the server agree on what is late. */
export const requestColumns = (now: string): DataTableColumn<QueueRow>[] => [
  { key: "player", header: "Player", render: row => <span className="fxp-row"><strong>{row.playerName}</strong>
    {row.guardianName && <ToneChip title={`Sent by ${row.guardianName}`}>Guardian</ToneChip>}
    {row.unpaid && <ToneChip tone="danger" title="Send to club is refused until the balance is paid in full">Unpaid</ToneChip>}
    {row.locked.length > 0 && <ToneChip tone="warning" title={row.locked.join(". ")}>Locked</ToneChip>}</span> },
  { key: "opportunity", header: "Opportunity", render: row => <span className="fxp-stack request-cell"><span className="fxp-row"><span>{row.title}</span>{row.matched && MATCHED_CHIP}<OpportunityStateBadge state={row.opportunityState} /></span><small className="muted">{row.detail}</small></span> },
  { key: "fit", header: "Fit", render: ({ fit, mismatches }) => <span className="fxp-row request-fit">
    <ToneChip tone={fit.levelState === "ok" ? "success" : fit.levelState === "off" ? "danger" : "warning"} title={`Minimum level: ${fit.minimum}`}>{`${playerLevelLabel(fit)}${fit.levelState === "off" ? ", below minimum" : ""}`}</ToneChip>
    <ToneChip tone={fit.passportState === "off" ? "danger" : fit.passportState === "unknown" ? "warning" : fit.passport ? "success" : "neutral"}>{fit.passport ? `${fit.passport} passport${fit.passportState === "off" ? ", does not fit" : ""}` : "Passport not known"}</ToneChip>
    <ToneChip tone={mismatches >= MISMATCH_PAUSE_AT - 1 ? "danger" : mismatches ? "warning" : "neutral"} title="Not a fit since the last unpause">{`${mismatches} of ${MISMATCH_PAUSE_AT} mismatches`}</ToneChip></span> },
  { key: "stage", header: "Stage", render: row => <span className="fxp-stack request-cell"><StatusBadge tone={requestTone(row.stage)}>{STAGE_LABEL[row.stage]}</StatusBadge>{answerBy(row) && <small className="muted">{answerBy(row)}</small>}</span> },
  { key: "waiting", header: "Waiting / Date", render: row => row.status !== "requested" ? <time dateTime={row.statusAt}>{shortDate(row.statusAt.slice(0, 10))}</time>
    : waitingLate(row.createdAt, Date.parse(now)) ? <ToneChip tone="danger" title="Unanswered for 48 hours or more">{`Waiting ${waitingText(row.createdAt, Date.parse(now))}`}</ToneChip> : <span>{`Waiting ${waitingText(row.createdAt, Date.parse(now))}`}</span> },
];

/**
 * Issue #862: the Player requests tab. The list is searched, filtered and paged on the server, and its filters live in the address (`filters`, changed through `onAddress`).
 * Review (or the row) opens the preview; the menu sets a status. A refusal shows under its row.
 */
export function PlayerRequestsPanel({ initial, filters, version, onAddress, onOpen, onChanged }: {
  /** The first page when the server already read it. */ initial: RequestQueuePage | null; filters: QueueFilters; /** Goes up when a status changed elsewhere (the preview). */ version: number;
  onAddress: (patch: Record<string, string>) => void; onOpen: (id: string) => void; onChanged: () => void;
}) {
  const router = useRouter(), { toast } = useToast();
  const [data, setData] = useState(initial ?? EMPTY), [loading, setLoading] = useState(!initial), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const { busy, notice, begin, dialogs } = useRequestActions((_, text) => { toast(text); onChanged(); });
  const query = new URLSearchParams(Object.entries(queueParams(filters)).filter(([, value]) => value)).toString();
  const shown = useRef(initial ? query : null), typed = useRef(filters.q), seen = useRef(version + retry);
  useEffect(() => {
    if (shown.current === query && seen.current === version + retry) return;
    const stop = new AbortController(), wait = typed.current === filters.q ? 0 : SEARCH_DELAY_MS;
    shown.current = query; typed.current = filters.q; seen.current = version + retry;
    setLoading(true); setError("");
    const timer = setTimeout(() => void (async () => {
      try {
        const response = await fetch(`/api/opportunity-requests${query ? `?${query}` : ""}`, { cache: "no-store", signal: stop.signal });
        if (!response.ok) { const message = await failureMessage(response, "The requests could not be loaded. Try again."); if (!stop.signal.aborted) setError(message); return; }
        const next = await response.json() as RequestQueuePage;
        if (!stop.signal.aborted) setData(next);
      } catch { if (!stop.signal.aborted) setError("We could not reach the server. Try again."); }
      finally { if (!stop.signal.aborted) setLoading(false); }
    })(), wait);
    // Unread again after a cleanup (React runs effects twice in development), so the next run reads the list.
    return () => { clearTimeout(timer); stop.abort(); shown.current = null; };
  }, [query, filters.q, version, retry]);
  const change = (patch: Partial<QueueFilters>) => onAddress(queueParams({ ...filters, page: 1, ...patch }));
  const filtered = !!(filters.q || filters.source || filters.country || filters.stages.length);
  const menu = (row: QueueRow): ActionMenuEntry[] => [
    ...actionsFor(row).map(action => ({ label: ACTION_LABEL[action], disabled: !!busy, tone: action === "not_a_fit" ? "danger" as const : undefined, onSelect: () => begin(row, action, row) })),
    ...(row.contactId ? [{ label: "Open player page", onSelect: () => router.push(playerRequestsHref(row.contactId!)) }] : []),
  ];
  return (
    <div className="fxp-stack">
      <p className="muted">Live players request open opportunities that fit them. Each status change notifies the player. {`At ${MISMATCH_PAUSE_AT} "Not a fit" since the last unpause, the player's requests pause.`} When a club responds, mark Club responded: the player then has the reply window to answer (48 hours by default). To put an opportunity in front of one player, open the player and use Match to player.</p>
      <ChipToggleGroup label="Stage" options={STAGE_OPTIONS} value={filters.stages} onChange={stages => change({ stages })} />
      <div className="fxp-row request-filters">
        <FormField label="Source"><Dropdown name="source" options={[{ value: "", label: "Anyone" }, ...REQUEST_SOURCES.map(value => ({ value, label: SOURCE_LABEL[value] }))]} value={filters.source} onChange={value => change({ source: value as RequestSource | "" })} /></FormField>
        <FormField label="Country"><Dropdown name="country" options={[{ value: "", label: "All countries" }, ...[...new Set([...data.countries, ...(filters.country ? [filters.country] : [])])].map(code => ({ value: code, label: countryName(code) }))]} value={filters.country} onChange={country => change({ country })} /></FormField>
      </div>
      <RecordDataTable<QueueRow> label="Player requests" rows={data.rows} rowKey={row => row.id} recordNoun={["request", "requests"]} stackOnMobile loading={loading} error={error || undefined} onRetry={() => setRetry(value => value + 1)}
        toolbarStart={<SegmentedControl label="Requests shown" clearable={false} options={VIEWS} value={filters.stages.length ? "" : filters.view} onChange={value => { if (value) change({ view: value, stages: [] }); }} />}
        search={filters.q} onSearchChange={q => change({ q })} searchPlaceholder="Search player, league or country" searchMaxLength={SEARCH_CAP}
        page={data.page} pages={data.pages} total={data.total} onPageChange={page => change({ page })} pageSize={filters.size} pageSizeOptions={QUEUE_SIZES} onPageSizeChange={size => change({ size })}
        emptyMessage={filtered ? "No requests match. Clear the search or the filters." : filters.view === "action" ? "No request waits for an answer." : "No requests yet."}
        columns={requestColumns(data.now)} onRowClick={row => onOpen(row.id)} rowLabel={row => `Open the request of ${row.playerName} for ${row.title}`}
        rowActions={row => <span className="request-actions">
          <Button type="button" size="small" onClick={() => onOpen(row.id)}>Review</Button>
          <ActionMenu label={`More actions for ${row.playerName}, ${row.title}`} items={menu(row)} />
        </span>}
        renderSubRow={row => notice?.id === row.id && notice.tone === "error" ? <Alert tone="error">{notice.text}</Alert> : null} />
      {dialogs}
    </div>
  );
}
