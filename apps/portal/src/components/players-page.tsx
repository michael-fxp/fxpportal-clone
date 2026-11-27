"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ActionMenu, Alert, Button, buttonClass, Card, Dropdown, Icon, IconButton, ConfirmModal, ReasonModal, RecordDataTable, SearchField, StatusBadge, Tabs, Tooltip, useToast } from "@fxp/design-system";
import type { ActionMenuEntry, ActionMenuItem, DataTableColumn, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { APPROVAL_TONE, approvalStatusLabel } from "@/lib/player-approvals";
import { PAUSE_REASON_MAX, profileText } from "@/lib/players";
import type { Player, PlayerTab, WorkflowAction } from "@/lib/players";
import { activeFilterCount, clearFilters, PAGE_SIZES, parsePlayerQuery, playerQueryString, SORT_OPTIONS, STATUS_LABELS, VIEW_TAB_LABELS, VIEW_TABS, withChange } from "@/lib/player-query";
import type { PlayerQuery, SortDir, SortKey, ViewTab } from "@/lib/player-query";
import { PlayerFilterPanel } from "./player-filter-panel";
import { PlayerPartnersEditor } from "./player-partners-editor";

const DONE: Record<WorkflowAction, string> = { activate: "was activated", complete: "was marked complete", pause: "was paused", unpause: "was unpaused", renew: "was renewed" };
const CONFIRM: Record<Exclude<WorkflowAction, "pause">, { title: string; confirm: string; text: (name: string) => string }> = {
  activate: { title: "Activate player", confirm: "Activate", text: name => `Activate ${name}? They leave Onboarding and move to the Active Players list.` },
  complete: { title: "Mark player complete", confirm: "Mark complete", text: name => `Mark ${name} as completed? They move to the Completed Players list and any pause is lifted.` },
  unpause: { title: "Unpause player", confirm: "Unpause", text: name => `Unpause ${name}? They return to the Active Players list.` },
  renew: { title: "Renew player", confirm: "Renew", text: name => `Renew ${name}? They leave the Completed Players list and return to Active Players.` },
};
const dash = <span className="muted">—</span>;
/** Workflow items per status: Onboarding activates (plan 0083), Active completes or pauses, Paused resumes, Completed renews. Issue #153: the row's status picks them, not the tab. */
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
 * Copy profile (always), then a divider and the workflow actions of the row's own status (issue #153: on every tab, All included; Onboarding: Activate, plan 0083).
 * A saved registration has View registration only. A row with no status has no workflow actions.
 */
export function playerMenuItems(player: Player, handlers: PlayerMenuHandlers): ActionMenuEntry[] {
  // A saved registration is not a GHL contact yet: it has no links, profile or workflow, only its Approvals page.
  if (player.registration) return [{ label: "View registration", onSelect: () => handlers.view(player) }];
  const links = LINKS.flatMap(({ kind, url, copied }): ActionMenuItem[] => [
    { label: `Open ${kind}`, onSelect: () => handlers.open(player[url]), disabled: !player[url] },
    { label: `Copy ${kind} link`, onSelect: () => handlers.copy(player[url], copied), disabled: !player[url] },
  ]);
  links.push({ label: "Copy profile", onSelect: () => handlers.copy(profileText(player), "Profile copied") });
  links.unshift({ label: "View details", onSelect: () => handlers.view(player) });
  const workflow = (player.status ? WORKFLOW_ITEMS[player.status] : []).map(({ action, label }): ActionMenuItem => ({ label, onSelect: () => handlers.workflow(player, action) }));
  return workflow.length ? [...links, { divider: true }, ...workflow] : links;
}

export type PlayerColumnKey = "name" | "status" | "window" | "region" | "country" | "position" | "partners" | "paymentPlan" | "actions";
const ALL_COLUMNS: PlayerColumnKey[] = ["name", "window", "region", "country", "position", "partners", "paymentPlan", "actions"];
/**
 * The columns of each tab, in order (plan 0071). All and Onboarding add Status after the name: where a saved registration is in the flow, or the contact's
 * D1 status (issue #153). Onboarding has no Partners. PR B turns this into the keyed column registry with the columns picker.
 */
export const TAB_COLUMNS: Record<ViewTab, PlayerColumnKey[]> = {
  all: ["name", "status", ...ALL_COLUMNS.filter(key => key !== "name")], active: ALL_COLUMNS, completed: ALL_COLUMNS, paused: ALL_COLUMNS,
  onboarding: ["name", "status", ...ALL_COLUMNS.filter(key => key !== "name" && key !== "partners")],
};
const STATUS_TONE: Record<PlayerTab, StatusTone> = { active: "success", paused: "warning", onboarding: "neutral", completed: "info" };
/** The owner's words for the plan. No value and `custom` show the dash; Approvals keeps its own labels. */
const PLAN_LABELS: Partial<Record<Player["paymentPlan"], string>> = { full: "Full Payment", split: "Split" };

/** The table's columns: `visible` picks which ones and in what order, by default the tab's list. */
export const playerColumns = (tab: ViewTab, handlers: PlayerMenuHandlers, visible: readonly PlayerColumnKey[] = TAB_COLUMNS[tab]): DataTableColumn<Player>[] => {
  const columns: Record<PlayerColumnKey, DataTableColumn<Player>> = {
    // The name opens the detail page in the same tab (plan 0068); a paused player (on any tab, issue #153) still shows the pause reason on hover.
    name: { key: "name", header: "Player name", render: row => row.status === "paused" ? <Tooltip content={row.pauseReason ? `Paused: ${row.pauseReason}` : "No pause reason recorded"}><Link className="player-name-link" href={playerHref(row)}>{row.name}</Link></Tooltip> : <Link className="player-name-link" href={playerHref(row)}>{row.name}</Link> },
    status: { key: "status", header: "Status", render: row => row.registration
      ? <StatusBadge tone={APPROVAL_TONE[row.registration.status]}>{approvalStatusLabel(row.registration.status)}</StatusBadge>
      : row.status ? <StatusBadge tone={STATUS_TONE[row.status]}>{STATUS_LABELS[row.status]}</StatusBadge> : dash },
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
    actions: { key: "actions", header: "Actions", render: row => <ActionMenu label={`Actions for ${row.name}`} items={playerMenuItems(row, handlers)} /> },
  };
  return visible.map(key => columns[key]);
};

type Counts = Record<ViewTab, number>;
type Listing = { rows: Player[]; total: number; page?: number; seeded?: boolean; counts?: Counts | null; regionCounts?: { EU: number; NonEU: number; unknown: number } };
const plural = (count: number) => `${count} ${count === 1 ? "player" : "players"}`;

/**
 * The admin Players page (issue #153, plan 0115 PR A): a header with the search, the status tabs with counts (All first and the default), the inline filter panel,
 * the results bar (total, EU and Non-EU counts, sort) and the table. All view state lives in the URL, read through `parsePlayerQuery` on every navigation:
 * a tab, filter, sort or page change is a new history entry (`router.push`), so Back restores the view before; typing and the page size replace the entry.
 */
export function PlayersPage() {
  const router = useRouter(), params = useSearchParams(), { toast } = useToast();
  const query = useMemo(() => parsePlayerQuery(params.toString()), [params]);
  const apiQuery = playerQueryString(query);
  const go = (next: PlayerQuery, mode: "push" | "replace" = "push") => {
    const qs = playerQueryString(next);
    router[mode](qs ? `/players?${qs}` : "/players", { scroll: false });
  };
  const change = (patch: Partial<PlayerQuery>, mode: "push" | "replace" = "push") => go(withChange(query, patch), mode);

  // Both search fields share this text; after a pause it goes to the URL as `q` (replacing the entry). Back or a link that changes `q` puts it back in the fields.
  const [search, setSearch] = useState(query.q), shownQ = useRef(query.q);
  useEffect(() => { if (query.q !== shownQ.current) { shownQ.current = query.q; setSearch(query.q); } }, [query.q]);
  useEffect(() => {
    if (search.trim() === query.q) return;
    const timer = setTimeout(() => { shownQ.current = search.trim(); change({ q: search }, "replace"); }, 350);
    return () => clearTimeout(timer);
    // `change` is rebuilt on every render; the timer only needs the latest text and query.
  }, [search, query.q]);

  // "/" focuses the header search unless focus is in a field. The navbar's "Go to page" search uses "/" too, so this listener runs first (capture) and stops it on this page.
  const searchInput = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable]")) return;
      if (!searchInput.current?.offsetParent) return;
      event.preventDefault(); event.stopImmediatePropagation(); searchInput.current.focus();
    };
    document.addEventListener("keydown", focus, true);
    return () => document.removeEventListener("keydown", focus, true);
  }, []);

  const [data, setData] = useState<Listing>({ rows: [], total: 0 });
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<{ player: Player; action: WorkflowAction } | null>(null), [busy, setBusy] = useState(false), [actionError, setActionError] = useState(""), [notice, setNotice] = useState("");
  const [partnersFor, setPartnersFor] = useState<Player | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setLoading(true); setError("");
      try {
        const url = `/api/players${apiQuery ? `?${apiQuery}` : ""}`;
        let response = await fetch(url, { signal: controller.signal });
        // A server error (a cold start that ran out of CPU time) is retried once before the error shows.
        if (response.status >= 500) { await new Promise(resolve => setTimeout(resolve, 700)); response = await fetch(url, { signal: controller.signal }); }
        if (!response.ok) throw new Error(await failureMessage(response, "Players could not be loaded."));
        const result = await response.json() as Listing;
        if (controller.signal.aborted) return;
        setData(result);
        // Counts keep their last value while loading; a failed count lookup (null) hides them.
        if (result.counts !== undefined) setCounts(result.counts);
        // A page past the end shows the last page: the address follows without a new history entry.
        if (result.page && result.page !== query.page) go({ ...query, page: result.page }, "replace");
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Players could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [apiQuery, retry]);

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
      // The list reloads for the row's new status and fresh counts (on All the row stays, with its new status and actions).
      const { player, action } = pending;
      setNotice(`${player.name} ${DONE[action]}.`); setPending(null); setRetry(value => value + 1);
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : "The player could not be updated. Try again.");
    } finally { setBusy(false); }
  }

  const filtered = activeFilterCount(query) > 0;
  const tabs = VIEW_TABS.map(value => ({ value, label: VIEW_TAB_LABELS[value], ...(counts ? { count: counts[value], countLabel: plural(counts[value]) } : {}) }));
  const clear = () => { setSearch(""); shownQ.current = ""; go(clearFilters(query)); };
  const empty = data.seeded === false ? "Not seeded yet."
    : filtered ? <span className="players-empty">No players match these filters.<Button type="button" variant="secondary" size="small" onClick={clear}>Clear filters</Button></span>
    : "No players in this list.";
  const regions = data.regionCounts;

  return (
    <div className="players-board">
      <header className="players-head">
        <div className="players-head__title">
          <p className="players-head__eyebrow">Player database</p>
          <h1>Players</h1>
        </div>
        <div className="players-head__tools">
          <SearchField className="players-head__search" variant="outline" label="Search players" placeholder="Search players" value={search} onChange={setSearch} shortcut={null} hint="/" inputRef={searchInput} />
          {/* Plan 0083: the manual import, the seed and import by email. Players is admin-only, so the links are too. */}
          <Link className={buttonClass({ variant: "secondary", size: "small" })} href="/players/field-check"><Icon name="warning-circle" size={14} />Field check</Link>
          <Link className={buttonClass({ variant: "secondary", size: "small" })} href="/players/import"><Icon name="download" size={14} />Import from GHL</Link>
          <Link className={buttonClass({ size: "small" })} href="/onboarding"><Icon name="user-plus" size={14} />New player</Link>
        </div>
      </header>
      {/* Plan 0083: Players are read from D1, so nothing is listed until the one-time seed has been applied. */}
      {data.seeded === false && <Alert tone="warning" title="Not seeded yet">Players show here after the one-time Lark seed. <Link href="/players/import">Run the seed</Link>.</Alert>}
      <Tabs tabs={tabs} active={query.tab} onChange={value => change({ tab: value as ViewTab })} label="Player lists" id="players-tabs" />
      <PlayerFilterPanel query={query} search={search} onSearch={setSearch} onChange={patch => change(patch)} onClear={clear} />
      <div className="players-results">
        <p className="players-results__count" role="status" aria-live="polite">{loading && !data.rows.length ? "Loading players…" : plural(data.total)}</p>
        {regions && <span className="players-results__badges">
          <StatusBadge tone="info">EU {regions.EU}</StatusBadge>
          <StatusBadge tone="neutral">Non-EU {regions.NonEU}</StatusBadge>
        </span>}
        <div className="players-results__sort">
          <span className="players-filters__label" id="players-sort-label">Sort</span>
          <Dropdown aria-labelledby="players-sort-label" size="sm" options={SORT_OPTIONS} value={`${query.sort}:${query.dir}`}
            onChange={value => { const [sort, dir] = value.split(":") as [SortKey, SortDir]; change({ sort, dir }); }} />
        </div>
      </div>
      <Card className="users-table-card">
        {notice && <p className="muted" role="status">{notice}</p>}
        <RecordDataTable label="Players" columns={playerColumns(query.tab, handlers)} rows={data.rows} rowKey={row => row.id}
          page={data.page ?? query.page} pages={Math.max(1, Math.ceil(data.total / query.pageSize))} total={data.total} onPageChange={page => change({ page })}
          pageSize={query.pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={pageSize => change({ pageSize }, "replace")} recordNoun={["player", "players"]}
          loading={loading} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={empty} />
      </Card>
      {pending?.action === "pause" && <ReasonModal open title="Pause player" description={`Pause ${pending.player.name}? They move to the Paused Players list.`} label="Reason for pausing" placeholder="Why is this player being paused?" maxLength={PAUSE_REASON_MAX} confirmLabel="Pause player" busy={busy} error={actionError} onSubmit={reason => void runAction(reason)} onClose={closeAction} />}
      {pending && pending.action !== "pause" && <ConfirmModal open title={CONFIRM[pending.action].title} description={CONFIRM[pending.action].text(pending.player.name)} confirmLabel={CONFIRM[pending.action].confirm} busy={busy} error={actionError} onConfirm={() => void runAction()} onClose={closeAction} />}
      {partnersFor && <PlayerPartnersEditor contactId={partnersFor.id} playerName={partnersFor.name} onClose={() => setPartnersFor(null)} onSaved={partners => {
        const id = partnersFor.id;
        setData(current => ({ ...current, rows: current.rows.map(row => row.id === id ? { ...row, partners: partners.map(partner => partner.name) } : row) }));
        setPartnersFor(null); toast(`Partners saved for ${partnersFor.name}`);
      }} />}
    </div>
  );
}
