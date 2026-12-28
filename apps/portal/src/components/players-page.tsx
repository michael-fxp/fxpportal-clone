"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { ActionMenu, Alert, Button, buttonClass, Card, ColumnPicker, Dropdown, Icon, IconButton, ConfirmModal, IssuesChip, PositionChips, ReasonModal, RecordDataTable, SegmentedControl, SelectableCardList, TablePagination, Tabs, ToneChip, Tooltip, useToast } from "@fxp/design-system";
import type { ActionMenuEntry, ActionMenuItem, ChipTone, DataTableColumn, IssueItem } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { ExportBody } from "@/lib/player-export";
import { APPROVAL_TONE, approvalStatusLabel } from "@/lib/player-approvals";
import { PAUSE_REASON_MAX, levelLabel, playerRange, profileText, withLevel } from "@/lib/players";
import { RETIRED_TIER, rangeLabel } from "@/lib/levels";
import type { PaymentState, Player, PlayerTab, VideoState, WorkflowAction } from "@/lib/players";
import { dueText, euroText, ghlBalanceState } from "@/lib/ghl-balance";
import { NO_CLIPS_YET, noClipsSince } from "@/lib/too-few-clips";
import type { PlayerIssues } from "@/lib/player-issues";
import { activeFilterCount, clearFilters, PAGE_SIZES, parsePlayerQuery, playerQueryString, POSITION_NAMES, SORT_OPTIONS, STATUS_LABELS, VIEW_TAB_LABELS, VIEW_TABS, withChange } from "@/lib/player-query";
import { formatMeasure } from "@/lib/body-measures";
import { COLUMN_HEADERS, defaultColumns, FIXED_COLUMNS, PLAYER_COLUMN_KEYS, visibleColumns } from "@/lib/player-columns";
import type { PlayerColumnKey } from "@/lib/player-columns";
import { formatPlayerId } from "@/lib/player-id";
import type { PlayerQuery, SortDir, SortKey, ViewTab } from "@/lib/player-query";
import { PlayerFilterPanel } from "./player-filter-panel";
import { PlayerViewsMenu } from "./player-views";
import { CopyButton, ExportButton } from "./player-bulk-actions";
import { ManagerPicker, useManagers } from "./player-manager-picker";
import { LevelPicker } from "./player-level-picker";
import type { EditTab } from "@/lib/player-edit";
// Issue #659: the Edit player modal (with its pickers and country lists) loads when a row opens it, not with the list.
const PlayerEditLoader = dynamic(() => import("./player-edit-loader").then(module => module.PlayerEditLoader), { loading: () => null });
import { NavLink } from "./nav-link";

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
  /** Issue #659: opens the Edit player modal, on its first tab or the one named (the Partners cell opens it on Opportunities). Without it the Partners cell is read only and the menu has no Edit player item. */
  editPlayer?: (player: Player, tab?: EditTab) => void;
  /** Issue #356: opens the Manager picker. Without it the menu has no Set manager item. */
  setManager?: (player: Player) => void;
  /** Issue #635: opens the Level picker. Without it the menu has no Set level item. */
  setLevel?: (player: Player) => void;
};

/** The player's detail page (plan 0068), keyed by GHL contact ID; a saved registration not approved yet opens its Approvals page instead. */
export const playerHref = (player: Pick<Player, "id" | "registration">) => `${player.registration ? "/approvals" : "/players"}/${encodeURIComponent(player.id)}`;

/**
 * The items of a row's Actions menu (plan 0044): View details (plan 0068), then Open and Copy for the CV, video and TM links (disabled without that link),
 * Copy profile (always), Set manager (issue #356), Set level (issue #635) and Edit player (issue #659, when the page offers it; partners are edited there), then a divider and the workflow actions of the row's own status (issue #153: on every tab,
 * All included; Onboarding: Activate, plan 0083). A saved registration has View registration only (a manager is set after approval). A row with no status has no workflow actions.
 */
export function playerMenuItems(player: Player, handlers: PlayerMenuHandlers): ActionMenuEntry[] {
  // A saved registration is not a GHL contact yet: it has no links, profile or workflow, only its Approvals page.
  if (player.registration) return [{ label: "View registration", onSelect: () => handlers.view(player) }];
  const links = LINKS.flatMap(({ kind, url, copied }): ActionMenuItem[] => [
    { label: `Open ${kind}`, onSelect: () => handlers.open(player[url]), disabled: !player[url] },
    { label: `Copy ${kind} link`, onSelect: () => handlers.copy(player[url], copied), disabled: !player[url] },
  ]);
  links.push({ label: "Copy profile", onSelect: () => handlers.copy(profileText(player), "Profile copied") });
  if (handlers.setManager) links.push({ label: "Set manager…", onSelect: () => handlers.setManager!(player) });
  if (handlers.setLevel) links.push({ label: "Set level…", onSelect: () => handlers.setLevel!(player) });
  if (handlers.editPlayer) links.push({ label: "Edit player…", onSelect: () => handlers.editPlayer!(player) });
  links.unshift({ label: "View details", onSelect: () => handlers.view(player) });
  const workflow = (player.status ? WORKFLOW_ITEMS[player.status] : []).map(({ action, label }): ActionMenuItem => ({ label, onSelect: () => handlers.workflow(player, action) }));
  return workflow.length ? [...links, { divider: true }, ...workflow] : links;
}

export type { PlayerColumnKey };
/**
 * The default columns of each tab (lib/player-columns.ts): Status on All and Onboarding; Manager, Partners, Window, Player ID and YouTube in the picker only.
 * The columns picker writes another list to the URL (`cols`); `playerColumns` takes it as `visible`.
 */
export const TAB_COLUMNS: Record<ViewTab, PlayerColumnKey[]> = Object.fromEntries(VIEW_TABS.map(tab => [tab, defaultColumns(tab)])) as Record<ViewTab, PlayerColumnKey[]>;
/** Issue #356: every coloured cell goes through the design system's chip tone set (`ToneChip`). */
const STATUS_TONE: Record<PlayerTab, ChipTone> = { active: "success", paused: "warning", onboarding: "info", completed: "neutral" };
const PAYMENT_TONE: Record<PaymentState, ChipTone> = { "Paid in full": "success", Overdue: "danger", "Payment recorded": "neutral", "No payment": "neutral", "No schedule": "neutral" };
const VIDEO_TONE: Record<Exclude<VideoState, "None">, ChipTone> = { OK: "success", "In progress": "warning", Broken: "danger", "Link only": "neutral" };

/** The name links to the detail page in the same tab (plan 0068); a paused player (on any tab, issue #153) shows the pause reason on hover. The club sits under the name. */
function NameCell({ row }: { row: Player }) {
  const link = <NavLink className="player-name-link" href={playerHref(row)}>{row.name}</NavLink>;
  const name = row.status === "paused" ? <Tooltip content={row.pauseReason ? `Paused: ${row.pauseReason}` : "No pause reason recorded"}>{link}</Tooltip> : link;
  return row.club ? <span className="players-name">{name}<small className="muted">{row.club}</small></span> : name;
}
const statusCell = (row: Player) => row.registration
  ? <ToneChip tone={APPROVAL_TONE[row.registration.status]}>{approvalStatusLabel(row.registration.status)}</ToneChip>
  : row.status ? <span className="players-status"><ToneChip tone={STATUS_TONE[row.status]}>{STATUS_LABELS[row.status]}</ToneChip>{row.vslOnly && <ToneChip tone="warning">VSL only</ToneChip>}</span> : dash;
const passportCell = (row: Player) => row.passportRegion || row.passportCountry.length
  ? <span className="players-passport">{row.passportRegion && <ToneChip tone={row.passportRegion === "EU" ? "info" : "warning"}>{row.passportRegion}</ToneChip>}{row.passportCountry.length > 0 && <span>{row.passportCountry.join(", ")}</span>}</span>
  : dash;
/** Main positions solid, secondary muted; an unknown split (an older snapshot) shows every chip muted (AC 11). */
const positionsCell = (row: Player) => row.positions.length
  ? <PositionChips primary={row.primaryPositions ?? row.positions} secondary={row.secondaryPositions ?? []} unknown={!row.primaryPositions} names={POSITION_NAMES} />
  : dash;
// Issue #844: a range shows as "From to To".
const levelCell = (row: Player) => row.level ? <ToneChip tone={row.level === RETIRED_TIER || row.levelFrom === RETIRED_TIER ? "neutral" : "gold"}>{levelLabel(row)}</ToneChip> : dash;
/** The plan (Custom included) and its state badge (issue "Payment state rules"). A failed lookup shows GHL's plan with no state. */
const paymentCell = (row: Player) => {
  const plan = row.payment?.plan, state = row.payment?.state;
  // Issue #501: the GHL balance (FXP Total Price, Total Amount Paid, FXP Next Due Date) under the plan: owing with its due date, or paid in full. Unknown adds nothing.
  const balance = row.balance ? ghlBalanceState(row.balance) : null;
  const balanceLine = balance && (balance.owingMinor > 0
    ? <><ToneChip tone="danger">{`${euroText(balance.owingMinor)} owing`}</ToneChip>{balance.dueOn && <span>{`Due ${dueText(balance.dueOn)}`}</span>}</>
    : <ToneChip tone="success">Balance paid</ToneChip>);
  if (!plan && !state && !balanceLine) return dash;
  return <span className="players-payment">{plan ? <span>{plan}</span> : dash}{state && <ToneChip tone={PAYMENT_TONE[state]}>{state}</ToneChip>}{balanceLine}</span>;
};
/** Issue #822: a player who said they have too few clips has no video, so the mark and its date stand in the column. */
const videoCell = (row: Player) => row.tooFewClipsAt ? <span className="players-video"><ToneChip tone="warning">{NO_CLIPS_YET}</ToneChip><span>{noClipsSince(row.tooFewClipsAt)}</span></span> : !row.video ? dash : row.video === "None" ? <span className="muted">None</span> : <ToneChip tone={VIDEO_TONE[row.video]}>{row.video}</ToneChip>;
/** The Issues popover's items: critical first, each flagged (issue #356). */
export const issueItems = (issues: PlayerIssues | undefined): IssueItem[] => issues ? [...issues.critical.map(item => ({ ...item, critical: true })), ...issues.issues] : [];
/** Issue #356: a dash for none, an amber count for data gaps, a red "N critical"; a click or Enter opens the list of fixes. A failed lookup (no issues) shows the dash. */
const issuesCell = (row: Player) => <IssuesChip items={issueItems(row.issues)} name={row.name} renderLink={(item, children) => <NavLink href={item.href}>{children}</NavLink>} />;
/** Issue #356: the manager's name, or a muted None; a registration has none until approval (the dash). */
const managerCell = (row: Player) => row.registration ? dash : row.manager ? <span className="players-manager">{row.manager.name}</span> : <span className="muted">None</span>;

/** The table's columns, keyed (the registry of lib/player-columns.ts): `visible` picks which ones, in table order; by default the tab's list. */
export const playerColumns = (tab: ViewTab, handlers: PlayerMenuHandlers, visible: readonly PlayerColumnKey[] = TAB_COLUMNS[tab]): DataTableColumn<Player>[] => {
  const columns: Record<PlayerColumnKey, DataTableColumn<Player>> = {
    name: { key: "name", header: COLUMN_HEADERS.name, render: row => <NameCell row={row} /> },
    status: { key: "status", header: COLUMN_HEADERS.status, render: statusCell },
    playerId: { key: "playerId", header: COLUMN_HEADERS.playerId, render: row => formatPlayerId(row.playerNumber) ?? dash },
    age: { key: "age", header: COLUMN_HEADERS.age, render: row => row.age ?? dash },
    height: { key: "height", header: COLUMN_HEADERS.height, render: row => formatMeasure("height", row.heightCm) || dash },
    weight: { key: "weight", header: COLUMN_HEADERS.weight, render: row => formatMeasure("weight", row.weightKg) || dash },
    passport: { key: "passport", header: COLUMN_HEADERS.passport, render: passportCell },
    positions: { key: "positions", header: COLUMN_HEADERS.positions, render: positionsCell },
    level: { key: "level", header: COLUMN_HEADERS.level, render: levelCell },
    manager: { key: "manager", header: COLUMN_HEADERS.manager, render: managerCell },
    payment: { key: "payment", header: COLUMN_HEADERS.payment, render: paymentCell },
    issues: { key: "issues", header: COLUMN_HEADERS.issues, render: issuesCell },
    video: { key: "video", header: COLUMN_HEADERS.video, render: videoCell },
    youtube: { key: "youtube", header: COLUMN_HEADERS.youtube, render: row => row.youtubeUrl
      ? <a className="players-link" href={row.youtubeUrl} target="_blank" rel="noopener noreferrer" aria-label={`YouTube video of ${row.name} (opens in a new tab)`}><Icon name="youtube-logo" size={16} />Watch</a> : dash },
    // Issue #140: the partners from D1 (2 chips, then +N), and a pencil for a player (not a saved registration) that opens Edit player on its Opportunities tab (issue #659).
    partners: { key: "partners", header: COLUMN_HEADERS.partners, render: row => <span className="ds-hub-chips">
      {row.partners.length ? <>{row.partners.slice(0, 2).map(name => <span className="ds-hub-chip" key={name}>{name}</span>)}{row.partners.length > 2 && <span className="ds-hub-chip" title={row.partners.slice(2).join(", ")}>+{row.partners.length - 2}</span>}</> : dash}
      {handlers.editPlayer && !row.registration && <IconButton aria-label={`Edit partners for ${row.name}`} onClick={() => handlers.editPlayer!(row, "opportunities")}><Icon name="edit" size={14} /></IconButton>}
    </span> },
    // Window edits arrive in a later phase; until then it is shown read-only.
    window: { key: "window", header: COLUMN_HEADERS.window, render: row => row.window || dash },
    actions: { key: "actions", header: COLUMN_HEADERS.actions, render: row => <ActionMenu label={`Actions for ${row.name}`} items={playerMenuItems(row, handlers)} /> },
  };
  return PLAYER_COLUMN_KEYS.filter(key => visible.includes(key)).map(key => columns[key]);
};

/** One player as a card (the Cards view, and the only view at 700px and under): name, status, age, passport, positions, level, manager, payment, issues, video and the Actions menu. */
export function PlayerCard({ row, handlers }: { row: Player; handlers: PlayerMenuHandlers }) {
  const id = formatPlayerId(row.playerNumber);
  const facts: [string, ReactNode][] = [
    ["Age", row.age ?? dash], ["Passport", passportCell(row)], ["Positions", positionsCell(row)], ["Level", levelCell(row)],
    ["Manager", managerCell(row)], ["Payment", paymentCell(row)], ["Issues", issuesCell(row)], ["Video", videoCell(row)],
  ];
  return (
    <article className="player-card">
      <header className="player-card__head">
        <div className="player-card__who"><NameCell row={row} />{id && <span className="muted player-card__id">ID {id}</span>}</div>
        <ActionMenu label={`Actions for ${row.name}`} items={playerMenuItems(row, handlers)} />
      </header>
      <div className="player-card__status">{statusCell(row)}</div>
      <dl className="player-card__facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </article>
  );
}


type Counts = Record<ViewTab, number>;
type Listing = { rows: Player[]; total: number; page?: number; seeded?: boolean; counts?: Counts | null; regionCounts?: { EU: number; NonEU: number; unknown: number } };
const plural = (count: number) => `${count} ${count === 1 ? "player" : "players"}`;

/**
 * The admin Players page (issue #153, plan 0115 PR A and B): a header with the search, the status tabs with counts (All first and the default), the inline filter panel,
 * the results bar (total, EU and Non-EU counts, selection, sort, Table or Cards, columns) and the table or the cards. At 700px and under only the cards show, the filters
 * fold behind a Filters button and Field check and Import from GHL move into the header's More menu. All view state lives in the URL, read through `parsePlayerQuery` on every navigation:
 * a tab, filter, sort or page change is a new history entry (`router.push`), so Back restores the view before; typing and the page size replace the entry.
 */
/** True at 700px and under (the Cards-only layout). False on the server and the first client render, so the markup matches. */
const NARROW = "(max-width: 700px)";
function useNarrow() {
  return useSyncExternalStore(change => {
    const list = window.matchMedia(NARROW);
    list.addEventListener("change", change);
    return () => list.removeEventListener("change", change);
  }, () => window.matchMedia(NARROW).matches, () => false);
}
/** The part of the query a selection belongs to: a tab, filter, search or sort change clears it; a page, page size, view or column change keeps it (PR C sends it). */
const selectionScope = (query: PlayerQuery) => playerQueryString({ ...query, page: 1, pageSize: 20, view: "table", cols: null });

/**
 * Issue #356: `roleLine` is the "what you can do here" line under the header (lib/role-line.ts, worked out on the server). Issue #540: it may be a streamed section (a
 * Suspense with a one-line placeholder), so the header paints before the role read; the line keeps one line of height either way.
 */
export function PlayersPage({ roleLine = "" }: { roleLine?: ReactNode } = {}) {
  const router = useRouter(), params = useSearchParams(), { toast } = useToast();
  const query = useMemo(() => parsePlayerQuery(params.toString()), [params]);
  const apiQuery = playerQueryString(query);
  const go = (next: PlayerQuery, mode: "push" | "replace" = "push") => {
    const qs = playerQueryString(next);
    router[mode](qs ? `/players?${qs}` : "/players", { scroll: false });
  };
  const change = (patch: Partial<PlayerQuery>, mode: "push" | "replace" = "push") => go(withChange(query, patch), mode);

  // The filter panel's search holds this text; after a pause it goes to the URL as `q` (replacing the entry). Back or a link that changes `q` puts it back in the fields.
  const [search, setSearch] = useState(query.q), shownQ = useRef(query.q);
  useEffect(() => { if (query.q !== shownQ.current) { shownQ.current = query.q; setSearch(query.q); } }, [query.q]);
  useEffect(() => {
    if (search.trim() === query.q) return;
    const timer = setTimeout(() => { shownQ.current = search.trim(); change({ q: search }, "replace"); }, 350);
    return () => clearTimeout(timer);
    // `change` is rebuilt on every render; the timer only needs the latest text and query.
  }, [search, query.q]);

  // "/" focuses the filter panel's search unless focus is in a field. The navbar's "Go to page" search uses "/" too, so this listener runs first (capture) and stops it on this page.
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
  const [editFor, setEditFor] = useState<{ player: Player; tab?: EditTab } | null>(null), [managerFor, setManagerFor] = useState<Player | null>(null), [levelFor, setLevelFor] = useState<Player | null>(null);
  const managers = useManagers();
  const narrow = useNarrow(), cards = narrow || query.view === "cards", [filtersOpen, setFiltersOpen] = useState(false);
  // A refresh after an edit keeps the rows on screen (no skeleton swap, no scroll jump); every other load shows the loading state.
  const quietLoad = useRef(false);
  const refreshRows = () => { quietLoad.current = true; setRetry(value => value + 1); };
  useEffect(() => {
    const controller = new AbortController(), quiet = quietLoad.current;
    quietLoad.current = false;
    (async () => {
      if (!quiet) setLoading(true);
      setError("");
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

  // Selection is by row key, client state only, kept across pages. "Select all N matching" (`allMatching`) stands for the whole filtered set: Export and Copy then send the
  // query, not ids. Unticking a row while it is on keeps the page's other rows ticked and drops the rest of the set.
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [allMatching, setAllMatching] = useState(false);
  const scope = selectionScope(query), shownScope = useRef(scope);
  useEffect(() => { if (scope !== shownScope.current) { shownScope.current = scope; setSelected(new Set()); setAllMatching(false); } }, [scope]);
  const pageKeys = useMemo(() => data.rows.map(row => row.id), [data.rows]);
  const shownSelected = useMemo(() => allMatching ? new Set(pageKeys) : selected, [allMatching, pageKeys, selected]);
  const pick = (keys: Iterable<string>) => { setAllMatching(false); setSelected(new Set(keys)); };
  const toggleSelected = (key: string) => { const next = new Set(shownSelected); if (next.has(key)) next.delete(key); else next.add(key); pick(next); };
  const clearSelection = () => pick([]);
  const selectedTotal = allMatching ? data.total : selected.size;
  // Offered once every row of the page is ticked and the filtered set is bigger than the selection.
  const offerAll = !allMatching && pageKeys.length > 0 && pageKeys.every(key => selected.has(key)) && data.total > selected.size;

  const handlers: PlayerMenuHandlers = {
    view: player => router.push(playerHref(player)),
    open: url => { window.open(url, "_blank", "noopener,noreferrer"); },
    copy: async (text, message) => {
      try { await navigator.clipboard.writeText(text); toast(message); } catch { toast("Could not copy", { tone: "error" }); }
    },
    workflow: (player, action) => { setNotice(""); setActionError(""); setPending({ player, action }); },
    editPlayer: (player, tab) => setEditFor({ player, tab }),
    setManager: player => setManagerFor(player),
    setLevel: player => setLevelFor(player),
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

  // Export and Copy (issue #153 PR C): the header Export always sends the query (the whole filtered set); the results bar sends the ticked ids, or the query when nothing is
  // ticked or "Select all N matching" is on. The server ignores page and pageSize.
  const wholeSet = (): ExportBody => ({ query: apiQuery });
  const selection = (): ExportBody => !allMatching && selected.size ? { query: apiQuery, ids: [...selected] } : { query: apiQuery };
  const scopeCount = selectedTotal || data.total;
  const viewQuery = playerQueryString({ ...query, page: 1 });

  const filtered = activeFilterCount(query) > 0;
  const tabs = VIEW_TABS.map(value => ({ value, label: VIEW_TAB_LABELS[value], ...(counts ? { count: counts[value], countLabel: plural(counts[value]) } : {}) }));
  const clear = () => { setSearch(""); shownQ.current = ""; go(clearFilters(query)); };
  const empty = data.seeded === false ? "Not seeded yet."
    : filtered ? <span className="players-empty">No players match these filters.<Button type="button" variant="secondary" size="small" onClick={clear}>Clear filters</Button></span>
    : "No players in this list.";
  const regions = data.regionCounts;
  const columns = visibleColumns(query.tab, query.cols);
  const pickerOptions = PLAYER_COLUMN_KEYS.map(key => ({ key, label: COLUMN_HEADERS[key], fixed: FIXED_COLUMNS.includes(key) }));
  const pages = Math.max(1, Math.ceil(data.total / query.pageSize)), page = data.page ?? query.page;
  const count = activeFilterCount(query);
  const more: ActionMenuEntry[] = [
    { label: "Field check", onSelect: () => router.push("/players/field-check") },
    { label: "Import from GHL", onSelect: () => router.push("/players/import") },
  ];
  const blocks = (count: number) => `Copy ${count} ${count === 1 ? "block" : "blocks"}`;

  return (
    <div className="players-board">
      <header className="players-head">
        <div className="players-head__title">
          <p className="players-head__eyebrow">Player database</p>
          <h1>Players</h1>
          {roleLine && <p className="players-head__role muted">{roleLine}</p>}
        </div>
        <div className="players-head__tools">
          {/* Plan 0083: the manual import, the seed and import by email. Players is admin-only, so the links are too. At 700px and under they are in the More menu. */}
          <NavLink className={buttonClass({ variant: "secondary", size: "small", className: "players-head__wide" })} href="/players/field-check"><Icon name="warning-circle" size={14} />Field check</NavLink>
          <NavLink className={buttonClass({ variant: "secondary", size: "small", className: "players-head__wide" })} href="/players/import"><Icon name="download" size={14} />Import from GHL</NavLink>
          {/* Issue #153 PR C: the whole filtered set, every page; shown on mobile too. */}
          <ExportButton label="Export" body={wholeSet} />
          <NavLink className={buttonClass({ size: "small" })} href="/onboarding"><Icon name="user-plus" size={14} />New player</NavLink>
          <span className="players-head__narrow"><ActionMenu label="More player actions" items={more} /></span>
        </div>
      </header>
      {/* Plan 0083: Players are read from D1, so nothing is listed until the one-time seed has been applied. */}
      {data.seeded === false && <Alert tone="warning" title="Not seeded yet">Players show here after the one-time Lark seed. <NavLink href="/players/import">Run the seed</NavLink>.</Alert>}
      <Tabs tabs={tabs} active={query.tab} onChange={value => change({ tab: value as ViewTab })} label="Player lists" id="players-tabs" />
      <Button type="button" variant="secondary" size="small" icon="filter" className="players-filters-toggle" aria-expanded={filtersOpen} aria-controls="players-filters" onClick={() => setFiltersOpen(value => !value)}>
        Filters{count > 0 && <span className="players-filters__count" aria-label={`, ${count} in use`}>{count}</span>}
      </Button>
      <PlayerFilterPanel id="players-filters" folded={!filtersOpen} managers={managers} query={query} search={search} searchRef={searchInput} onSearch={setSearch} onChange={patch => change(patch)} onClear={clear} />
      <div className="players-results">
        <p className="players-results__count" role="status" aria-live="polite">{loading && !data.rows.length ? "Loading players…" : plural(data.total)}</p>
        {regions && <span className="players-results__badges">
          <ToneChip tone="info" mono>{regions.EU} EU</ToneChip>
          <ToneChip tone="warning" mono>{regions.NonEU} Non-EU</ToneChip>
        </span>}
        <PlayerViewsMenu current={viewQuery} onOpen={saved => router.push(saved ? `/players?${saved}` : "/players", { scroll: false })} />
        {(selectedTotal > 0 || offerAll) && <span className="players-results__selected">
          <span role="status">{allMatching ? `All ${data.total} selected` : `${selected.size} selected`}</span>
          {offerAll && <Button type="button" variant="clear" size="small" onClick={() => setAllMatching(true)}>Select all {data.total} matching</Button>}
          <Button type="button" variant="clear" size="small" onClick={clearSelection}>Clear selection</Button></span>}
        <div className="players-results__tools">
          <div className="players-results__sort">
            {/* The mockup has no visible label: the choice ("Name, A to Z") says what it is; screen readers still hear "Sort". */}
            <span className="sr-only" id="players-sort-label">Sort</span>
            <Dropdown aria-labelledby="players-sort-label" size="sm" options={SORT_OPTIONS} value={`${query.sort}:${query.dir}`}
              onChange={value => { const [sort, dir] = value.split(":") as [SortKey, SortDir]; change({ sort, dir }); }} />
          </div>
          {!narrow && <SegmentedControl size="sm" label="View" clearable={false} options={[{ value: "table", label: "Table" }, { value: "cards", label: "Cards" }]} value={query.view}
            onChange={view => go({ ...query, view: view === "cards" ? "cards" : "table" })} />}
          {!cards && <ColumnPicker options={pickerOptions} value={columns} onChange={cols => go({ ...query, cols })} onReset={query.cols ? () => go({ ...query, cols: null }) : undefined} />}
          {data.total > 0 && <>
            <ExportButton label={selectedTotal ? `Export ${selectedTotal} selected` : `Export ${data.total}`} body={selection} />
            <CopyButton label={blocks(scopeCount)} body={selection} />
          </>}
        </div>
      </div>
      {notice && <p className="muted" role="status">{notice}</p>}
      {cards ? <div className="players-cards">
        <SelectableCardList label="Players" items={data.rows} itemKey={row => row.id} itemName={row => row.name} renderCard={row => <PlayerCard row={row} handlers={handlers} />}
          selected={shownSelected} onToggle={toggleSelected} loading={loading} skeleton={narrow ? 3 : 6} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={empty} />
        {/* The cards share the table's pager: the same rows, page and page size. */}
        <TablePagination label="Players" page={page} pages={pages} total={data.total} shown={data.rows.length} onPageChange={next => change({ page: next })}
          pageSize={query.pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={pageSize => change({ pageSize }, "replace")} recordNoun={["player", "players"]} loading={loading} />
      </div> : <Card className="users-table-card">
        <RecordDataTable label="Players" columns={playerColumns(query.tab, handlers, columns)} rows={data.rows} rowKey={row => row.id} rowName={row => row.name}
          selectable selectedCount={false} selectedKeys={shownSelected} onSelectionChange={keys => pick(keys)}
          page={page} pages={pages} total={data.total} onPageChange={next => change({ page: next })}
          pageSize={query.pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={pageSize => change({ pageSize }, "replace")} recordNoun={["player", "players"]}
          loading={loading} skeletonRows={Math.min(query.pageSize, 8)} error={error} onRetry={() => setRetry(value => value + 1)} emptyMessage={empty} />
      </Card>}
      {pending?.action === "pause" && <ReasonModal open title="Pause player" description={`Pause ${pending.player.name}? They move to the Paused Players list.`} label="Reason for pausing" placeholder="Why is this player being paused?" maxLength={PAUSE_REASON_MAX} confirmLabel="Pause player" busy={busy} error={actionError} onSubmit={reason => void runAction(reason)} onClose={closeAction} />}
      {pending && pending.action !== "pause" && <ConfirmModal open title={CONFIRM[pending.action].title} description={CONFIRM[pending.action].text(pending.player.name)} confirmLabel={CONFIRM[pending.action].confirm} busy={busy} error={actionError} onConfirm={() => void runAction()} onClose={closeAction} />}
      {editFor && <PlayerEditLoader contactId={editFor.player.id} playerName={editFor.player.name} initialTab={editFor.tab} onClose={() => setEditFor(null)} onPartlySaved={refreshRows} onSaved={fields => {
        // The row reads the saved values (level, positions, passport, partners, name) from the list again, with no page reload.
        const { name } = editFor.player;
        setEditFor(null); refreshRows(); toast(`Saved for ${name}: ${fields.join(", ")}`);
      }} />}
      {managerFor && <ManagerPicker contactId={managerFor.id} playerName={managerFor.name} current={managerFor.manager ?? null} managers={managers} onClose={() => setManagerFor(null)} onSaved={manager => {
        const { id, name } = managerFor;
        setData(current => ({ ...current, rows: current.rows.map(row => row.id === id ? { ...row, manager } : row) }));
        setManagerFor(null); toast(manager ? `Manager set to ${manager.name} for ${name}` : `Manager cleared for ${name}`);
      }} />}
      {levelFor && <LevelPicker contactId={levelFor.id} playerName={levelFor.name} current={playerRange(levelFor)} onClose={() => setLevelFor(null)} onSaved={range => {
        const { id, name } = levelFor;
        // The Issues cell loses "Level not set" with it.
        setData(current => ({ ...current, rows: current.rows.map(row => row.id === id ? { ...withLevel(row, range), ...(row.issues ? { issues: { ...row.issues, issues: row.issues.issues.filter(issue => issue.code !== "level_missing") } } : {}) } : row) }));
        setLevelFor(null); toast(`Level set to ${rangeLabel(range)} for ${name}`);
      }} />}
    </div>
  );
}
