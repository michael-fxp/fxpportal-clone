"use client";
import { useEffect, useState } from "react";
import { Card, ConfirmModal, Dropdown, Icon, IconButton, IconLink, ReasonModal, RecordDataTable, Tabs, Tooltip } from "@fxp/design-system";
import type { IconName } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { countAdvanced, filtersToParams, PAUSE_REASON_MAX, PLAYER_TABS, profileText, tabLabels } from "@/lib/players";
import type { AdvancedFilters, Player, PlayerTab, WorkflowAction } from "@/lib/players";
import { PlayerFiltersModal } from "./player-filters-modal";

const PAGE_SIZES = [20, 50, 100] as const;
const WINDOWS = ["Single", "Double"];
const DONE: Record<WorkflowAction, string> = { complete: "was marked complete", pause: "was paused", unpause: "was unpaused", renew: "was renewed" };
const CONFIRM: Record<Exclude<WorkflowAction, "pause">, { title: string; icon: IconName; confirm: string; text: (name: string) => string }> = {
  complete: { title: "Mark player complete", icon: "check", confirm: "Mark complete", text: name => `Mark ${name} as completed? They move to the Completed Players list and any pause is lifted.` },
  unpause: { title: "Unpause player", icon: "play", confirm: "Unpause", text: name => `Unpause ${name}? They return to the Active Players list.` },
  renew: { title: "Renew player", icon: "renew", confirm: "Renew", text: name => `Renew ${name}? They leave the Completed Players list and return to Active Players.` },
};
const tabs = PLAYER_TABS.map(value => ({ value, label: tabLabels[value] }));

/** External-link action opens the link in a new tab, copy puts it on the clipboard. Both are disabled without a link. */
function LinkPair({ url, kind, name }: { url: string; kind: string; name: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  }
  return (
    <span className="ds-icon-pair">
      <Tooltip content={url ? `Open ${kind}` : `${kind} not available`}>
        <IconLink href={url || null} className="ds-icon-action" aria-label={url ? `Open ${name} ${kind}` : `${name} ${kind} not available`}><Icon name="external-link" size={16} /></IconLink>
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
/** Buttons per tab: Active completes or pauses, Paused resumes, Completed renews. Onboarding has none yet. */
const ROW_ACTIONS: Partial<Record<PlayerTab, { action: WorkflowAction; icon: IconName; label: string }[]>> = {
  active: [{ action: "complete", icon: "check", label: "Mark complete" }, { action: "pause", icon: "pause", label: "Pause" }],
  paused: [{ action: "unpause", icon: "play", label: "Unpause" }],
  completed: [{ action: "renew", icon: "renew", label: "Renew" }],
};

function RowActions({ player, tab, onAction }: { player: Player; tab: PlayerTab; onAction: (player: Player, action: WorkflowAction) => void }) {
  const actions = ROW_ACTIONS[tab];
  if (!actions) return <span className="muted">Not available for onboarding players</span>;
  return (
    <span className="ds-icon-pair">
      {actions.map(({ action, icon, label }) => (
        <Tooltip key={action} content={label}>
          <IconButton className="ds-icon-action" aria-label={`${label} ${player.name}`} onClick={() => onAction(player, action)}><Icon name={icon} size={16} /></IconButton>
        </Tooltip>
      ))}
    </span>
  );
}

const columns = (tab: PlayerTab, onAction: (player: Player, action: WorkflowAction) => void): DataTableColumn<Player>[] => [
  { key: "name", header: "Player name", render: row => tab === "paused" ? <Tooltip content={row.pauseReason ? `Paused: ${row.pauseReason}` : "No pause reason recorded"}><strong>{row.name}</strong></Tooltip> : <strong>{row.name}</strong> },
  // Window and partner edits arrive in a later phase; until then they are shown read-only.
  { key: "window", header: "Window", render: row => <Dropdown className="players-window" options={WINDOWS} value={row.window} disabled aria-label={`Window for ${row.name}`} /> },
  { key: "region", header: "Passport region", render: row => row.passportRegion || dash },
  { key: "country", header: "Passport country", render: row => row.passportCountry.join(", ") || dash },
  { key: "position", header: "Player position", render: row => row.positions.join(", ") || dash },
  { key: "partners", header: "Partners", render: row => row.partners.length ? <span className="ds-hub-chips">{row.partners.slice(0, 2).map(name => <span className="ds-hub-chip" key={name}>{name}</span>)}{row.partners.length > 2 && <span className="ds-hub-chip" title={row.partners.slice(2).join(", ")}>+{row.partners.length - 2}</span>}</span> : dash },
  { key: "cv", header: "CV", render: row => <LinkPair url={row.cvUrl} kind="CV" name={row.name} /> },
  { key: "video", header: "Video", render: row => <LinkPair url={row.videoUrl} kind="video" name={row.name} /> },
  { key: "tm", header: "TM", render: row => <LinkPair url={row.tmUrl} kind="Transfermarkt" name={row.name} /> },
  { key: "profile", header: "Profile", render: row => <ProfileCopy player={row} /> },
  { key: "actions", header: "Actions", render: row => <RowActions player={row} tab={tab} onAction={onAction} /> },
];

export function PlayersPage() {
  const [tab, setTab] = useState<PlayerTab>("active"), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [search, setSearch] = useState(""), [q, setQ] = useState(""), [advanced, setAdvanced] = useState<AdvancedFilters>({}), [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState<{ rows: Player[]; total: number }>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<{ player: Player; action: WorkflowAction } | null>(null), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");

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
        let response = await fetch(`/api/approved-players?${params}`, { signal: controller.signal });
        // A server error (a cold start that ran out of CPU time, a GHL hiccup) is retried once before the error shows.
        if (response.status >= 500) { await new Promise(resolve => setTimeout(resolve, 700)); response = await fetch(`/api/approved-players?${params}`, { signal: controller.signal }); }
        if (!response.ok) throw new Error(await failureMessage(response, "Players could not be loaded."));
        const result = await response.json() as { rows: Player[]; total: number };
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Players could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [tab, page, pageSize, q, advanced, retry]);

  function closeAction() { setPending(null); setActionError(""); }
  async function runAction(reason?: string) {
    if (!pending || busy) return;
    setBusy(true); setActionError("");
    try {
      const response = await fetch(`/api/approved-players/${encodeURIComponent(pending.player.id)}/workflow`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: pending.action, reason }) });
      if (!response.ok) throw new Error(await failureMessage(response, "The player could not be updated. Try again."));
      // The player now belongs to another tab: drop the row here, then reload for fresh totals.
      const { player, action } = pending;
      setData(current => ({ rows: current.rows.filter(row => row.id !== player.id), total: Math.max(0, current.total - 1) }));
      setNotice(`${player.name} ${DONE[action]}.`); setPending(null); setRetry(value => value + 1);
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : "The player could not be updated. Try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="admin-grid">
      <Card className="users-table-card">
        {notice && <p className="muted" role="status">{notice}</p>}
        <RecordDataTable label="Players" toolbarStart={<Tabs tabs={tabs} active={tab} onChange={value => { setTab(value as PlayerTab); setPage(1); }} label="Player lists" id="players-tabs" />} columns={columns(tab, (player, action) => { setNotice(""); setActionError(""); setPending({ player, action }); })} rows={data.rows} rowKey={row => row.id}
          search={search} onSearchChange={setSearch} searchPlaceholder="Search players"
          onFilterClick={() => setFiltersOpen(true)} activeFilters={countAdvanced(advanced)}
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["player", "players"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage="No players match this list or search." />
      </Card>
      {pending?.action === "pause" && <ReasonModal open title="Pause player" icon="pause" description={`Pause ${pending.player.name}? They move to the Paused Players list.`} label="Reason for pausing" placeholder="Why is this player being paused?" maxLength={PAUSE_REASON_MAX} confirmLabel="Pause player" busy={busy} error={actionError} onSubmit={reason => void runAction(reason)} onClose={closeAction} />}
      {pending && pending.action !== "pause" && <ConfirmModal open title={CONFIRM[pending.action].title} icon={CONFIRM[pending.action].icon} description={CONFIRM[pending.action].text(pending.player.name)} confirmLabel={CONFIRM[pending.action].confirm} busy={busy} error={actionError} onConfirm={() => void runAction()} onClose={closeAction} />}
      {filtersOpen && <PlayerFiltersModal applied={advanced} onClose={() => setFiltersOpen(false)} onApply={filters => { setAdvanced(filters); setPage(1); setFiltersOpen(false); }} />}
    </div>
  );
}
