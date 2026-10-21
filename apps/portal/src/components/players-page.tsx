"use client";
import { useEffect, useState } from "react";
import { Card, Dropdown, Icon, IconButton, IconLink, RecordDataTable, Tabs, Tooltip } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { countAdvanced, filtersToParams, PLAYER_TABS, profileText, tabLabels } from "@/lib/players";
import type { AdvancedFilters, Player, PlayerTab } from "@/lib/players";
import { PlayerFiltersModal } from "./player-filters-modal";

const PAGE_SIZES = [20, 50, 100] as const;
const WINDOWS = ["Single", "Double"];
const tabs = PLAYER_TABS.map(value => ({ value, label: tabLabels[value] }));

/** Eye opens the link in a new tab, copy puts it on the clipboard. Both are disabled without a link. */
function LinkPair({ url, kind, name }: { url: string; kind: string; name: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  }
  return (
    <span className="ds-icon-pair">
      <Tooltip content={url ? `Open ${kind}` : `${kind} not available`}>
        <IconLink href={url || null} className={url ? "ds-icon-action is-on" : "ds-icon-action"} aria-label={url ? `Open ${name} ${kind}` : `${name} ${kind} not available`}><Icon name="eye" size={16} /></IconLink>
      </Tooltip>
      <Tooltip content={copied ? "Copied" : url ? `Copy ${kind} link` : `No ${kind} link to copy`}>
        <IconButton className="ds-icon-action" aria-label={copied ? `${name} ${kind} link copied` : `Copy ${name} ${kind} link`} disabled={!url} onClick={() => void copy()}><Icon name={copied ? "check" : "copy"} size={16} /></IconButton>
      </Tooltip>
    </span>
  );
}

/** Copies the player's name with CV, video and TM links. */
function ProfileCopy({ player }: { player: Player }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(profileText(player)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  }
  return (
    <Tooltip content={copied ? "Copied" : "Copy profile"}>
      <IconButton className="ds-icon-action" aria-label={copied ? `${player.name} profile copied` : `Copy ${player.name} profile`} onClick={() => void copy()}><Icon name={copied ? "check" : "copy"} size={16} /></IconButton>
    </Tooltip>
  );
}

const dash = <span className="muted">—</span>;
const columns: DataTableColumn<Player>[] = [
  { key: "name", header: "Player name", render: row => <strong>{row.name}</strong> },
  // Window and partner edits arrive in phase 2; until then they are shown read-only.
  { key: "window", header: "Window", render: row => <Dropdown className="players-window" options={WINDOWS} value={row.window} disabled aria-label={`Window for ${row.name}`} /> },
  { key: "region", header: "Passport region", render: row => row.passportRegion || dash },
  { key: "country", header: "Passport country", render: row => row.passportCountry.join(", ") || dash },
  { key: "position", header: "Player position", render: row => row.positions.join(", ") || dash },
  { key: "partners", header: "Partners", render: row => row.partners.length ? <span className="ds-hub-chips">{row.partners.slice(0, 2).map(name => <span className="ds-hub-chip" key={name}>{name}</span>)}{row.partners.length > 2 && <span className="ds-hub-chip" title={row.partners.slice(2).join(", ")}>+{row.partners.length - 2}</span>}</span> : dash },
  { key: "cv", header: "CV", render: row => <LinkPair url={row.cvUrl} kind="CV" name={row.name} /> },
  { key: "video", header: "Video", render: row => <LinkPair url={row.videoUrl} kind="video" name={row.name} /> },
  { key: "tm", header: "TM", render: row => <LinkPair url={row.tmUrl} kind="Transfermarkt" name={row.name} /> },
  { key: "profile", header: "Profile", render: row => <ProfileCopy player={row} /> },
  { key: "actions", header: "Actions", render: row => <span className="ds-icon-pair"><Tooltip content="Mark complete (coming soon)"><IconButton className="ds-icon-action" aria-label={`Mark ${row.name} complete`} disabled><Icon name="check" size={16} /></IconButton></Tooltip><Tooltip content="Pause (coming soon)"><IconButton className="ds-icon-action" aria-label={`Pause ${row.name}`} disabled><Icon name="pause" size={16} /></IconButton></Tooltip></span> },
];

export function PlayersPage() {
  const [tab, setTab] = useState<PlayerTab>("active"), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [search, setSearch] = useState(""), [q, setQ] = useState(""), [advanced, setAdvanced] = useState<AdvancedFilters>({}), [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState<{ rows: Player[]; total: number }>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);

  // Typing waits briefly so each keystroke is not a GHL request.
  useEffect(() => { const timer = setTimeout(() => { setQ(search); setPage(1); }, 350); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ tab, page: String(page), pageSize: String(pageSize) });
        if (q) params.set("q", q);
        filtersToParams(advanced, params);
        const response = await fetch(`/api/players?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "Players could not be loaded."));
        const result = await response.json() as { rows: Player[]; total: number };
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Players could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [tab, page, pageSize, q, advanced, retry]);

  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Player records, partner visibility and status</p><h1>Player Portal Management</h1></div>
      <Card className="users-table-card">
        <RecordDataTable label="Players" toolbarStart={<Tabs tabs={tabs} active={tab} onChange={value => { setTab(value as PlayerTab); setPage(1); }} label="Player lists" id="players-tabs" />} columns={columns} rows={data.rows} rowKey={row => row.id}
          search={search} onSearchChange={setSearch} searchPlaceholder="Search players"
          onFilterClick={() => setFiltersOpen(true)} activeFilters={countAdvanced(advanced)}
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["player", "players"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage="No players match this list or search." />
      </Card>
      {filtersOpen && <PlayerFiltersModal applied={advanced} onClose={() => setFiltersOpen(false)} onApply={filters => { setAdvanced(filters); setPage(1); setFiltersOpen(false); }} />}
    </div>
  );
}
