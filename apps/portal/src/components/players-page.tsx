"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActionMenu, Alert, buttonClass, Card, Icon, IconButton, ConfirmModal, ReasonModal, RecordDataTable, StatusBadge, Tabs, Tooltip, useToast } from "@fxp/design-system";
import type { ActionMenuEntry, ActionMenuItem, DataTableColumn } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { APPROVAL_TONE, approvalStatusLabel } from "@/lib/player-approvals";
import { countAdvanced, filtersToParams, PAUSE_REASON_MAX, PLAYER_TABS, profileText, tabLabels } from "@/lib/players";
import type { AdvancedFilters, Player, PlayerTab, WorkflowAction } from "@/lib/players";
import { PlayerFiltersModal } from "./player-filters-modal";
import { PlayerPartnersEditor } from "./player-partners-editor";

const PAGE_SIZES = [20, 50, 100] as const;
const DONE: Record<WorkflowAction, string> = { activate: "was activated", complete: "was marked complete", pause: "was paused", unpause: "was unpaused", renew: "was renewed" };
const CONFIRM: Record<Exclude<WorkflowAction, "pause">, { title: string; confirm: string; text: (name: string) => string }> = {
  activate: { title: "Activate player", confirm: "Activate", text: name => `Activate ${name}? They leave Onboarding and move to the Active Players list.` },
  complete: { title: "Mark player complete", confirm: "Mark complete", text: name => `Mark ${name} as completed? They move to the Completed Players list and any pause is lifted.` },
  unpause: { title: "Unpause player", confirm: "Unpause", text: name => `Unpause ${name}? They return to the Active Players list.` },
  renew: { title: "Renew player", confirm: "Renew", text: name => `Renew ${name}? They leave the Completed Players list and return to Active Players.` },
};
const tabs = PLAYER_TABS.map(value => ({ value, label: tabLabels[value] }));

const dash = <span className="muted">—</span>;
/** Workflow items per tab: Onboarding activates (plan 0083), Active completes or pauses, Paused resumes, Completed renews. */
const WORKFLOW_ITEMS: Record<PlayerTab, { action: WorkflowAction; label: string }[]> = {
  onboarding: [{ action: "activate", label: "Activate" }],
  active: [{ action: "complete", label: "Mark complete" }, { action: "pause", label: "Pause" }],
  paused: [{ action: "unpause", label: "Unpause" }],
  completed: [{ action: "renew", label: "Renew" }],
};
const LINKS = [
  { kind: "CV", url: "cvUrl", copied: "CV link copied" },
  { kind: "video", url: "videoUrl", copied: "Video link copied" },
  { kind: "TM", url: "tmUrl", copied: "TM link copied" },
] as const;

export type PlayerMenuHandlers = {
  /** Opens the player's detail page (plan 0068). */
  view: (player: Player) => void;
  /** Opens a link in a new tab. */
  open: (url: string) => void;
  /** Puts text on the clipboard, then shows the message as a toast (or "Could not copy"). */
  copy: (text: string, message: string) => void;
  /** Starts a workflow action (opens its confirm or reason dialog). */
  workflow: (player: Player, action: WorkflowAction) => void;
  /** Opens the Edit partners dialog (issue #140). Without it the Partners cell is read only. */
  editPartners?: (player: Player) => void;
};

/** The player's detail page (plan 0068), keyed by GHL contact ID; a saved registration not approved yet opens its Approvals page instead. */
export const playerHref = (player: Pick<Player, "id" | "registration">) => `${player.registration ? "/approvals" : "/players"}/${encodeURIComponent(player.id)}`;

/**
 * The items of a row's Actions menu (plan 0044): View details (plan 0068), then Open and Copy for the CV, video and TM links (disabled without that link),
 * Copy profile (always), then a divider and the workflow actions of the tab (Onboarding: Activate, plan 0083). A saved registration (Onboarding) has View registration only.
 */
export function playerMenuItems(player: Player, tab: PlayerTab, handlers: PlayerMenuHandlers): ActionMenuEntry[] {
  // A saved registration is not a GHL contact yet: it has no links, profile or workflow, only its Approvals page.
  if (player.registration) return [{ label: "View registration", onSelect: () => handlers.view(player) }];
  const links = LINKS.flatMap(({ kind, url, copied }): ActionMenuItem[] => [
    { label: `Open ${kind}`, onSelect: () => handlers.open(player[url]), disabled: !player[url] },
    { label: `Copy ${kind} link`, onSelect: () => handlers.copy(player[url], copied), disabled: !player[url] },
  ]);
  links.push({ label: "Copy profile", onSelect: () => handlers.copy(profileText(player), "Profile copied") });
  links.unshift({ label: "View details", onSelect: () => handlers.view(player) });
  const workflow = WORKFLOW_ITEMS[tab].map(({ action, label }): ActionMenuItem => ({ label, onSelect: () => handlers.workflow(player, action) }));
  return workflow.length ? [...links, { divider: true }, ...workflow] : links;
}

export type PlayerColumnKey = "name" | "status" | "window" | "region" | "country" | "position" | "partners" | "paymentPlan" | "actions";
const ALL_COLUMNS: PlayerColumnKey[] = ["name", "window", "region", "country", "position", "partners", "paymentPlan", "actions"];
/** The columns of each tab, in order (plan 0071). */
/** Onboarding adds Status after the name: where a saved registration is in the flow, or Approved for a GHL contact. */
export const TAB_COLUMNS: Record<PlayerTab, PlayerColumnKey[]> = { active: ALL_COLUMNS, completed: ALL_COLUMNS, paused: ALL_COLUMNS, onboarding: ["name", "status", ...ALL_COLUMNS.filter(key => key !== "name" && key !== "partners")] };
/** The owner's words for the plan. No value and `custom` show the dash; Approvals keeps its own labels. */
const PLAN_LABELS: Partial<Record<Player["paymentPlan"], string>> = { full: "Full Payment", split: "Split" };

/** The table's columns: `visible` picks which ones and in what order, by default the tab's list. */
export const playerColumns = (tab: PlayerTab, handlers: PlayerMenuHandlers, visible: readonly PlayerColumnKey[] = TAB_COLUMNS[tab]): DataTableColumn<Player>[] => {
  const columns: Record<PlayerColumnKey, DataTableColumn<Player>> = {
    // The name opens the detail page in the same tab (plan 0068); on the Paused tab it still shows the pause reason on hover.
    name: { key: "name", header: "Player name", render: row => tab === "paused" ? <Tooltip content={row.pauseReason ? `Paused: ${row.pauseReason}` : "No pause reason recorded"}><Link className="player-name-link" href={playerHref(row)}>{row.name}</Link></Tooltip> : <Link className="player-name-link" href={playerHref(row)}>{row.name}</Link> },
    status: { key: "status", header: "Status", render: row => row.registration
      ? <StatusBadge tone={APPROVAL_TONE[row.registration.status]}>{approvalStatusLabel(row.registration.status)}</StatusBadge>
      : <StatusBadge tone="success" icon="check-circle">Approved</StatusBadge> },
    // Window edits arrive in a later phase; until then it is shown read-only.
    window: { key: "window", header: "Window", render: row => row.window || dash },
    region: { key: "region", header: "Passport region", render: row => row.passportRegion || dash },
    country: { key: "country", header: "Passport country", render: row => row.passportCountry.join(", ") || dash },
    position: { key: "position", header: "Player position", render: row => row.positions.join(", ") || dash },
    // Issue #140: the partners from D1 (2 chips, then +N), and an Edit partners button for a player (not a saved registration).
    partners: { key: "partners", header: "Partners", render: row => <span className="ds-hub-chips">
      {row.partners.length ? <>{row.partners.slice(0, 2).map(name => <span className="ds-hub-chip" key={name}>{name}</span>)}{row.partners.length > 2 && <span className="ds-hub-chip" title={row.partners.slice(2).join(", ")}>+{row.partners.length - 2}</span>}</> : dash}
      {handlers.editPartners && !row.registration && <IconButton aria-label={`Edit partners for ${row.name}`} onClick={() => handlers.editPartners!(row)}><Icon name="edit" size={14} /></IconButton>}
    </span> },
    paymentPlan: { key: "paymentPlan", header: "Payment Plan", render: row => PLAN_LABELS[row.paymentPlan] ?? dash },
    actions: { key: "actions", header: "Actions", render: row => <ActionMenu label={`Actions for ${row.name}`} items={playerMenuItems(row, tab, handlers)} /> },
  };
  return visible.map(key => columns[key]);
};

export function PlayersPage() {
  const [tab, setTab] = useState<PlayerTab>("active"), [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [search, setSearch] = useState(""), [q, setQ] = useState(""), [advanced, setAdvanced] = useState<AdvancedFilters>({}), [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState<{ rows: Player[]; total: number; seeded?: boolean }>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const { toast } = useToast(), router = useRouter();
  const [pending, setPending] = useState<{ player: Player; action: WorkflowAction } | null>(null), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");
  const [partnersFor, setPartnersFor] = useState<Player | null>(null);

  // Typing waits briefly so each keystroke is not a request.
  useEffect(() => { const timer = setTimeout(() => { setQ(search); setPage(1); }, 350); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ tab, page: String(page), pageSize: String(pageSize) });
        if (q) params.set("q", q);
        filtersToParams(advanced, params);
        let response = await fetch(`/api/players?${params}`, { signal: controller.signal });
        // A server error (a cold start that ran out of CPU time) is retried once before the error shows.
        if (response.status >= 500) { await new Promise(resolve => setTimeout(resolve, 700)); response = await fetch(`/api/players?${params}`, { signal: controller.signal }); }
        if (!response.ok) throw new Error(await failureMessage(response, "Players could not be loaded."));
        const result = await response.json() as { rows: Player[]; total: number; seeded?: boolean };
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Players could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [tab, page, pageSize, q, advanced, retry]);

  const handlers: PlayerMenuHandlers = {
    view: player => router.push(playerHref(player)),
    open: url => { window.open(url, "_blank", "noopener,noreferrer"); },
    copy: async (text, message) => {
      try { await navigator.clipboard.writeText(text); toast(message); } catch { toast("Could not copy", { tone: "error" }); }
    },
    workflow: (player, action) => { setNotice(""); setActionError(""); setPending({ player, action }); },
    editPartners: player => setPartnersFor(player),
  };

  function closeAction() { setPending(null); setActionError(""); }
  async function runAction(reason?: string) {
    if (!pending || busy) return;
    setBusy(true); setActionError("");
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(pending.player.id)}/workflow`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: pending.action, reason }) });
      if (!response.ok) {
        const message = await failureMessage(response, "The player could not be updated. Try again.");
        // 409: the player moved on elsewhere. The dialog closes, the reason shows as an error toast (it has no button left to sit under), and the list reloads.
        if (response.status === 409) { setPending(null); toast(message, { tone: "error" }); setRetry(value => value + 1); return; }
        throw new Error(message);
      }
      // The player now belongs to another tab: drop the row here, then reload for fresh totals.
      const { player, action } = pending;
      setData(current => ({ ...current, rows: current.rows.filter(row => row.id !== player.id), total: Math.max(0, current.total - 1) }));
      setNotice(`${player.name} ${DONE[action]}.`); setPending(null); setRetry(value => value + 1);
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : "The player could not be updated. Try again.");
    } finally { setBusy(false); }
  }

  return (
    <div className="admin-grid">
      <Card className="users-table-card">
        {/* Plan 0083: the manual import, the seed and import by email. Players is admin-only, so the link is too. */}
        <div className="players-tools"><Link className={buttonClass({ variant: "secondary", size: "small" })} href="/players/field-check"><Icon name="warning-circle" size={14} />Field check</Link><Link className={buttonClass({ variant: "secondary", size: "small" })} href="/players/import"><Icon name="download" size={14} />Import from GHL</Link></div>
        {/* Plan 0083: Players are read from D1, so nothing is listed until the one-time seed has been applied. */}
        {data.seeded === false && <Alert tone="warning" title="Not seeded yet">Players show here after the one-time Lark seed. <Link href="/players/import">Run the seed</Link>.</Alert>}
        {notice && <p className="muted" role="status">{notice}</p>}
        <RecordDataTable label="Players" toolbarStart={<Tabs tabs={tabs} active={tab} onChange={value => { setTab(value as PlayerTab); setPage(1); }} label="Player lists" id="players-tabs" />} columns={playerColumns(tab, handlers)} rows={data.rows} rowKey={row => row.id}
          search={search} onSearchChange={setSearch} searchPlaceholder="Search players"
          onFilterClick={() => setFiltersOpen(true)} activeFilters={countAdvanced(advanced)}
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["player", "players"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={data.seeded === false ? "Not seeded yet." : "No players match this list or search."} />
      </Card>
      {pending?.action === "pause" && <ReasonModal open title="Pause player" description={`Pause ${pending.player.name}? They move to the Paused Players list.`} label="Reason for pausing" placeholder="Why is this player being paused?" maxLength={PAUSE_REASON_MAX} confirmLabel="Pause player" busy={busy} error={actionError} onSubmit={reason => void runAction(reason)} onClose={closeAction} />}
      {pending && pending.action !== "pause" && <ConfirmModal open title={CONFIRM[pending.action].title} description={CONFIRM[pending.action].text(pending.player.name)} confirmLabel={CONFIRM[pending.action].confirm} busy={busy} error={actionError} onConfirm={() => void runAction()} onClose={closeAction} />}
      {partnersFor && <PlayerPartnersEditor contactId={partnersFor.id} playerName={partnersFor.name} onClose={() => setPartnersFor(null)} onSaved={partners => {
        const id = partnersFor.id;
        setData(current => ({ ...current, rows: current.rows.map(row => row.id === id ? { ...row, partners: partners.map(partner => partner.name) } : row) }));
        setPartnersFor(null); toast(`Partners saved for ${partnersFor.name}`);
      }} />}
      {filtersOpen && <PlayerFiltersModal applied={advanced} onClose={() => setFiltersOpen(false)} onApply={filters => { setAdvanced(filters); setPage(1); setFiltersOpen(false); }} />}
    </div>
  );
}
