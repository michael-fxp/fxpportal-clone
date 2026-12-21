"use client";
import { useEffect, useMemo, useState } from "react";
import { NavLink } from "./nav-link";
import { ActionStack, Alert, Button, Card, CardHeader, Checkbox, ConfirmModal, DataTable, Dropdown, FormField, Input, Item, ItemGroup, RecordDataTable, SearchField, SegmentedControl, StatBand, StatusBadge, UploadDropzone } from "@fxp/design-system";
import type { DataTableColumn, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { PlayerSyncCard } from "./player-sync-card";
import { LaunchReadinessCard } from "./launch-readiness-card";
import { readLarkWorkbook } from "@/lib/lark-sheet";
import type { Grid, LarkWorkbook } from "@/lib/lark-sheet";
import { confirmSummary, EMAIL_NO_CONTACT, EMAIL_OTHER_TYPE, isWritable, larkTabLabels, LARK_TABS, PLAYER_STATUSES, selectedIds, statusLabels, unappliedLabels } from "@/lib/player-import";
import type { ImportPreview, LarkInput, PlayerStatus, PreviewRow } from "@/lib/player-import";
import { unmappedLabels } from "@/lib/sheet-profile";
import { SyncHistoryCard } from "./sync-history-card";
import { CODE_TTL_MINUTES, LAUNCH_MODES, LAUNCH_MODE_LABELS } from "@/lib/launch";
import type { LaunchMode } from "@/lib/launch";
import { CV_IMPORT_BATCH, CV_IMPORT_FAILURE_LABEL, cvCountsText, cvRunText } from "@/lib/cv-ghl-import";
import type { CvImportFailed, CvImportReport } from "@/lib/cv-ghl-import";
import { CvLinkSwitchCard } from "./cv-link-switch-card";

/**
 * Players › Import (plan 0083; issue #532). Before the seed: the workbook upload and the seed preview, from the sheet only (Sheet1 and the status tabs). After it: who
 * seeded and when, Import by email (the only way to add a player later), accounts, activation and CVs; at the bottom, the sync history. The preview is stateless: the
 * admin's ticks stay in the browser until Confirm sends them with the sheet. Built from the design system; notices sit under their button.
 */
type ImportState = { seeded: boolean; seed: { appliedAt: string; appliedBy: string } | null };
/** The accounts part of a report (plan 0097, issue #486): password-less invited accounts; an import sends no invites. */
type SkipCounts = Record<"no_email" | "invalid_email" | "shared_email" | "has_account" | "guard", number>;
type AccountPart = { accountsCreated?: number; accountsSkipped?: SkipCounts; accountsError?: true };
type Report = { added: number; alreadyAdded: string[]; skipped: number } & AccountPart;
const SKIP_LABELS: Record<keyof SkipCounts, string> = { no_email: "no email", invalid_email: "invalid email", shared_email: "email shared with another player", has_account: "already has an account", guard: "not allowed by the staging mail guard" };
const skipText = (skipped: SkipCounts) => { const parts = (Object.keys(SKIP_LABELS) as (keyof SkipCounts)[]).filter(key => skipped[key] > 0).map(key => `${skipped[key]} ${SKIP_LABELS[key]}`); return parts.length ? parts.join(", ") : "none"; };
/** The accounts sentence under an import result, or "" when the report has none. */
export const accountsText = (part: AccountPart) => part.accountsError ? " Player accounts could not be created; use Create accounts below."
  : part.accountsCreated === undefined ? "" : ` Accounts created: ${part.accountsCreated}. No invites sent. Skipped: ${skipText(part.accountsSkipped!)}.`;

const STATUS_OPTIONS = PLAYER_STATUSES.map(value => ({ value, label: statusLabels[value] }));
const STATUS_TONES: Record<PlayerStatus, StatusTone> = { active: "success", paused: "warning", onboarding: "info", completed: "neutral" };
const MATCH_FILTERS = [{ value: "exact", label: "Exact" }, { value: "possible", label: "Possible" }, { value: "existing", label: "Already a player" }] as const;
const PAGE_SIZES = [25, 50, 100] as const;
const XLSX_ACCEPT = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const dash = <span className="muted">—</span>;
const when = (iso: string) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }); };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A refused request, with its status (a 409 means the seed state changed since this page loaded). */
class RequestError extends Error { constructor(message: string, readonly status: number) { super(message); } }
async function postJson<T>(path: string, body: unknown, fallback: string): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new RequestError(await failureMessage(response, fallback), response.status);
  return response.json() as Promise<T>;
}
const messageOf = (failure: unknown, fallback: string) => (failure instanceof Error ? failure.message : fallback);

/**
 * The workbook, parsed in the browser with SheetJS CE (decision 11). Numbers keep every digit (a phone is not shown as 6.39E+11) and real date cells come as
 * YYYY-MM-DD, so the type checks see the values as GHL exported them.
 */
async function readLarkFile(file: File): Promise<LarkWorkbook> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", dense: true, cellDates: true });
  const sheets: Record<string, Grid> = Object.fromEntries(workbook.SheetNames.map(name => [name, XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "", raw: false, rawNumbers: true, dateNF: "yyyy-mm-dd", blankrows: false })]));
  return readLarkWorkbook(sheets);
}

export function PlayerImportPage() {
  const [state, setState] = useState<ImportState | null>(null), [stateError, setStateError] = useState(""), [reload, setReload] = useState(0), [runs, setRuns] = useState(0);
  const [files, setFiles] = useState<File[]>([]), [problems, setProblems] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ preview: ImportPreview; lark: LarkInput } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [report, setReport] = useState<Report | null>(null), [ignored, setIgnored] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/players/import").then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The import could not be loaded."));
      const next = await response.json() as ImportState;
      if (live) { setState(next); setStateError(""); }
    }).catch((failure: unknown) => { if (live) setStateError(messageOf(failure, "The import could not be loaded.")); });
    return () => { live = false; };
  }, [reload]);

  async function runPreview() {
    setBusy(true); setError(""); setProblems([]); setReport(null); setPreview(null); setIgnored(0);
    try {
      if (!files[0]) throw new Error("Choose the workbook first.");
      const read = await readLarkFile(files[0]).catch(() => ({ missing: ["The file could not be read as an Excel workbook."] }));
      if ("missing" in read) { setProblems(read.missing); return; }
      setIgnored(read.ignored);
      setPreview({ lark: read.lark, preview: await postJson<ImportPreview>("/api/players/import/preview", { lark: read.lark }, "The preview could not be built. Try again.") });
    } catch (failure) {
      setError(messageOf(failure, "The preview could not be built. Try again."));
      // The seed state changed since this page loaded (another admin seeded): reload it, so a stale upload goes away.
      if (failure instanceof RequestError && failure.status === 409) { setFiles([]); setReload(value => value + 1); }
    } finally { setBusy(false); }
  }

  if (stateError) return <div className="admin-grid"><h1 className="sr-only">Import players</h1><Alert tone="error">{stateError}</Alert></div>;
  if (!state) return <div className="admin-grid"><h1 className="sr-only">Import players</h1><p className="muted" role="status">Loading…</p></div>;
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Import players</h1>
      <Card className="import-card">
        <CardHeader title={state.seeded ? "Players seeded" : "Seed Players from the workbook"} />
        <div className="fxp-stack">
          {state.seeded
            ? <p>Seeded on {when(state.seed!.appliedAt)} by {state.seed!.appliedBy}. The workbook is not read again. Add a later player with Import by email below; the scheduled sync never adds players.</p>
            : <>
              <p>The seed runs once. The status tabs (Active, Paused &amp; Completed, and Onboarding) decide who is imported and with which status. Sheet1 gives each player&apos;s contact ID and profile. Nothing is read from GHL for the players, and nothing is written until you confirm.</p>
              <UploadDropzone label="Workbook" accept={XLSX_ACCEPT} typeLabel="Excel workbook (.xlsx)" maxBytes={10 * 1024 * 1024} help="The .xlsx export of From GHL players. It is checked in this browser first: a column whose values do not fit its type (for example emails under Payment Status) stops the seed." value={files} onChange={next => { setFiles(next); setProblems([]); }} singleFileName disabled={busy} />
            </>}
          {!state.seeded && <ActionStack notice={<>
            {problems.length > 0 && <Alert tone="error" title="The workbook can&apos;t be used yet"><ul className="import-problems">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul></Alert>}
            {ignored > 0 && <Alert tone="warning" title="Rows ignored">{plural(ignored, "status-tab row")} with a status but no player name {ignored === 1 ? "was" : "were"} ignored.</Alert>}
            {error && <Alert tone="error">{error}</Alert>}
          </>}>
            <Button type="button" icon="eye" loading={busy} disabled={!files.length} onClick={() => void runPreview()}>Preview seed</Button>
          </ActionStack>}
          {report && <Alert tone="success" title="Seed done">{reportText(report)} <NavLink className="link" href="/players">Open Players</NavLink></Alert>}
        </div>
      </Card>
      {preview && <ImportPreviewPanel key={JSON.stringify(preview.preview.counts)} preview={preview.preview} lark={preview.lark} onApplied={applied => { setReport(applied); setPreview(null); setFiles([]); setReload(value => value + 1); }} onStale={message => { setPreview(null); setFiles([]); setError(message); setReload(value => value + 1); }} />}
      {state.seeded && <EmailImportCard />}
      {state.seeded && <PlayerAccountsCard />}
      {state.seeded && <LaunchReadinessCard />}
      {state.seeded && <LaunchCard />}
      {state.seeded && <ApprovedCvImportCard />}
      {state.seeded && <CvLinkSwitchCard />}
      {/* Sibling keys are prefixed: two bare counters both start at 0 and collide (plan 0084 retro, bug 1). */}
      <PlayerSyncCard key={`sync-${reload}`} seeded={state.seeded} onRun={() => setRuns(value => value + 1)} />
      {/* Always last on the page, below Last sync: every sync run, newest first. Read only. Sync now reloads it. */}
      <SyncHistoryCard key={`history-${runs}`} />
    </div>
  );
}

const reportText = (report: Report) =>
  `Seed applied: ${plural(report.added, "player")} added, ${report.alreadyAdded.length} already added by someone else (kept as they were), ${report.skipped} left out.${accountsText(report)}`;

/** The preview table, its counts and filters, the rows that will not be imported (with the reason), and Confirm with its dialog. */
function ImportPreviewPanel({ preview, lark, onApplied, onStale }: { preview: ImportPreview; lark: LarkInput; onApplied: (report: Report) => void; onStale: (message: string) => void }) {
  const [choices, setChoices] = useState<Map<string, boolean>>(new Map());
  const [match, setMatch] = useState<(typeof MATCH_FILTERS)[number]["value"] | "">(""), [status, setStatus] = useState<PlayerStatus | "">(""), [search, setSearch] = useState("");
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[1]);
  const [confirming, setConfirming] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return preview.rows.filter(row => (!match || (match === "existing" ? !isWritable(row) : isWritable(row) && row.lark.match === match)) && (!status || row.status === status)
      && (!q || row.name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q) || row.contactId.toLowerCase().includes(q)));
  }, [preview, match, status, search]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), shown = rows.slice((page - 1) * pageSize, page * pageSize);
  const selected = useMemo(() => new Set(selectedIds(preview, choices)), [preview, choices]);
  const summary = confirmSummary(preview, choices);
  const counts = useMemo(() => Object.fromEntries(PLAYER_STATUSES.map(key => [key, preview.rows.filter(row => isWritable(row) && row.status === key).length])) as Record<PlayerStatus, number>, [preview]);

  const columns: DataTableColumn<PreviewRow>[] = [
    { key: "contact", header: "Contact ID", render: row => <code className="import-id">{row.contactId}</code> },
    { key: "name", header: "Sheet1 name and email", render: row => <span className="import-person"><strong>{row.name}</strong><span className="muted">{row.email || "No email"}</span></span> },
    { key: "status", header: "Status", render: row => <span className="import-badges"><StatusBadge tone={STATUS_TONES[row.status]}>{statusLabels[row.status]}</StatusBadge>{row.vslOnly && <StatusBadge tone="warning">VSL only</StatusBadge>}</span> },
    { key: "tab", header: "Status tab", render: row => <span className="import-person"><span>{row.lark.name}</span><span className="muted">{larkTabLabels[row.lark.tab]} · {row.lark.match === "exact" ? "exact match" : "possible match, check it"}{row.bothTabs ? " · on both tabs" : ""}</span>{row.lark.details && <span className="muted">{row.lark.details}</span>}</span> },
    { key: "current", header: "In the portal", render: row => row.currentStatus ? <StatusBadge tone="neutral">{`Already a player: ${statusLabels[row.currentStatus]}`}</StatusBadge> : <StatusBadge tone="info">New</StatusBadge> },
  ];

  async function applySeed() {
    setBusy(true); setError("");
    try { onApplied(await postJson<Report>("/api/players/import/apply", { lark, contactIds: selectedIds(preview, choices) }, "The seed could not be written. Try again.")); }
    catch (failure) {
      const message = messageOf(failure, "The seed could not be written. Try again.");
      // A 409 means the preview is stale: it closes, and the reason moves under the Preview button.
      if (failure instanceof RequestError && failure.status === 409) onStale(message); else setError(message);
    }
    finally { setBusy(false); }
  }

  const { matches } = preview.counts;
  return (
    <>
      <Card className="users-table-card">
        <CardHeader title="Seed preview" />
        <div className="fxp-stack">
          <StatBand items={[{ label: "New players", value: String(preview.counts.new) }, ...PLAYER_STATUSES.map(key => ({ label: statusLabels[key], value: String(counts[key]) })), { label: "Not imported", value: String(preview.unapplied.length + preview.notOnTab.length) }]} />
          <p className="muted">Name matches. {LARK_TABS.map(tab => `${larkTabLabels[tab]}: ${matches[tab].exact} exact, ${matches[tab].possible} possible, ${matches[tab].ambiguous} ambiguous, ${matches[tab].none} no match`).join(". ")}.</p>
          {preview.unmapped.length > 0 && <Alert tone="warning" title="Sheet1 columns not written">{preview.unmapped.map(item => `${item.header} (${unmappedLabels[item.reason]})`).join(", ")}.</Alert>}
        </div>
        <RecordDataTable label="Seed preview" columns={columns} rows={shown} rowKey={row => row.contactId}
          toolbarStart={<div className="fxp-row">
            <SegmentedControl label="Filter by match" value={match} onChange={value => { setMatch(value); setPage(1); }} options={MATCH_FILTERS} />
            <SegmentedControl label="Filter by status" value={status} onChange={value => { setStatus(value); setPage(1); }} options={STATUS_OPTIONS} />
          </div>}
          search={search} onSearchChange={value => { setSearch(value); setPage(1); }} searchPlaceholder="Name, email or contact ID"
          selectable isRowSelectable={isWritable} selectedKeys={selected} onSelectionChange={keys => setChoices(current => {
            const next = new Map(current);
            for (const row of shown) if (isWritable(row)) next.set(row.contactId, keys.has(row.contactId));
            return next;
          })}
          page={page} pages={pages} total={rows.length} onPageChange={setPage} pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }}
          recordNoun={["player", "players"]} emptyMessage="No players match these filters." />
        <ActionStack>
          <Button type="button" icon="check" onClick={() => { setError(""); setConfirming(true); }}>Confirm seed</Button>
        </ActionStack>
      </Card>
      <NotImportedCard preview={preview} />
      {confirming && <ConfirmModal open size="lg" title="Apply the one-time seed" confirmLabel="Apply seed" busy={busy} error={error}
        description="This is the one-time seed: it can't be run again. After it, add players with Import by email. Staff change statuses with the Players actions."
        onConfirm={() => void applySeed()} onClose={() => setConfirming(false)}>
        {summary.added === 0 && <Alert tone="error" title="No player will be added">Applying still uses up the one-time seed. Later players come only from Import by email.</Alert>}
        <ItemGroup>
          <Item size="sm" icon="user-plus" title={`${plural(summary.added, "player")} added`} />
          <Item size="sm" icon="x-circle" title={`${summary.excluded} left out`} description="Unticked rows, possible matches included." />
          <Item size="sm" icon="warning" title={`${plural(summary.unapplied + summary.notOnTab, "row")} not imported`} description={`${summary.unapplied} status-tab ${summary.unapplied === 1 ? "row" : "rows"} and ${plural(summary.notOnTab, "Sheet1 contact")} on no status tab.`} />
        </ItemGroup>
      </ConfirmModal>}
    </>
  );
}

const NOT_IMPORTED_FILTERS = [{ value: "tab", label: "Status-tab rows" }, { value: "sheet1", label: "Sheet1, on no tab" }] as const;
/** Issue #532 (AC 4, 5): every row the seed will not import, with the reason: status-tab rows (blank or unknown status, no match, several matches, a duplicate) and Sheet1 contacts on no tab. */
function NotImportedCard({ preview }: { preview: ImportPreview }) {
  const [view, setView] = useState<(typeof NOT_IMPORTED_FILTERS)[number]["value"]>("tab"), [limit, setLimit] = useState(100);
  const total = preview.unapplied.length + preview.notOnTab.length;
  if (!total) return null;
  const tabRows = preview.unapplied.slice(0, limit), sheetRows = preview.notOnTab.slice(0, limit), more = (view === "tab" ? preview.unapplied.length : preview.notOnTab.length) - limit;
  return (
    <Card>
      <CardHeader title={`Not imported (${total})`} />
      <div className="fxp-stack">
        <p className="muted">These rows don&apos;t block the seed. Fix the workbook and preview again, or add a player later with Import by email.</p>
        <SegmentedControl label="Show" clearable={false} value={view} onChange={value => { if (value) { setView(value); setLimit(100); } }}
          options={NOT_IMPORTED_FILTERS.map(option => ({ ...option, label: `${option.label} (${option.value === "tab" ? preview.unapplied.length : preview.notOnTab.length})` }))} />
        {view === "tab" ? <DataTable>
          <thead><tr><th scope="col">Name on the tab</th><th scope="col">Tab</th><th scope="col">Status</th><th scope="col">Why</th><th scope="col">Sheet1 candidates</th></tr></thead>
          <tbody>{tabRows.map((row, index) => <tr key={`${row.tab}-${row.name}-${index}`}>
            <td>{row.name}{row.details && <div className="muted">{row.details}</div>}</td><td>{larkTabLabels[row.tab]}</td><td>{row.status ? statusLabels[row.status] : row.statusText ?? dash}</td>
            <td>{unappliedLabels[row.reason]}</td>
            <td>{row.candidates.length ? row.candidates.map(candidate => <div key={candidate.contactId}><code className="import-id">{candidate.contactId}</code> {candidate.name}{candidate.email ? `, ${candidate.email}` : ""}</div>) : dash}</td>
          </tr>)}</tbody>
        </DataTable> : <DataTable>
          <thead><tr><th scope="col">Contact ID</th><th scope="col">Sheet1 name</th><th scope="col">Email</th><th scope="col">Why</th></tr></thead>
          <tbody>{sheetRows.map(row => <tr key={row.contactId}><td><code className="import-id">{row.contactId}</code></td><td>{row.name}</td><td>{row.email || dash}</td><td>On no status tab</td></tr>)}</tbody>
        </DataTable>}
        {more > 0 && <ActionStack><Button type="button" variant="secondary" size="small" icon="chevron" onClick={() => setLimit(value => value + 100)}>Show more ({more} left)</Button></ActionStack>}
      </div>
    </Card>
  );
}

type EmailMatch = { contactId: string; name: string; email: string; tags: string[]; currentStatus: PlayerStatus | null };
type EmailResult = { contactId: string; name: string; outcome: "added" | "refreshed" | "already_added"; status: PlayerStatus; message: string } & AccountPart;

/** Import by email (decision 14): find the player-type contact, check its card, then add it with a status or refresh it. */
function EmailImportCard() {
  const [email, setEmail] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [matches, setMatches] = useState<EmailMatch[]>([]), [picked, setPicked] = useState<EmailMatch | null>(null), [status, setStatus] = useState<PlayerStatus | "">("");
  const [result, setResult] = useState<EmailResult | null>(null), [applying, setApplying] = useState(false), [applyError, setApplyError] = useState("");
  const pick = (match: EmailMatch) => { setPicked(match); setStatus(""); setResult(null); setApplyError(""); };

  async function find() {
    setBusy(true); setError(""); setNotice(""); setMatches([]); setPicked(null); setResult(null);
    try {
      const found = await postJson<{ matches: EmailMatch[]; outcome?: "other_type" | "none" }>("/api/players/import/email/preview", { email }, "The email could not be looked up. Try again.");
      setMatches(found.matches);
      if (found.matches.length === 1) pick(found.matches[0]);
      if (found.outcome) setNotice(found.outcome === "other_type" ? EMAIL_OTHER_TYPE : EMAIL_NO_CONTACT);
    } catch (failure) { setError(messageOf(failure, "The email could not be looked up. Try again.")); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!picked) return;
    setApplying(true); setApplyError("");
    try { setResult(await postJson<EmailResult>("/api/players/import/email/apply", { contactId: picked.contactId, ...(picked.currentStatus ? {} : { status }) }, "The player could not be written. Try again.")); }
    catch (failure) { setApplyError(messageOf(failure, "The player could not be written. Try again.")); }
    finally { setApplying(false); }
  }

  return (
    <Card>
      <CardHeader title="Import by email" />
      <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void find(); }}>
        <p className="muted">The way to add a player after the seed: one player-type GHL contact, whatever its tags, with the status you pick. A contact that is already a player is only refreshed.</p>
        <FormField label="Player email"><Input type="email" name="email" autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} required /></FormField>
        <ActionStack notice={<>{error && <Alert tone="error">{error}</Alert>}{notice && <Alert>{notice}</Alert>}</>}>
          <Button type="submit" variant="secondary" icon="search" loading={busy} disabled={!email.trim()}>Find contact</Button>
        </ActionStack>
      </form>
      {matches.length > 1 && <div className="fxp-stack import-email-matches">
        <p>{matches.length} player-type contacts use this email. Pick the player.</p>
        <ItemGroup>{matches.map(match => <Item key={match.contactId} variant="outline" size="sm" icon="user" title={match.name} description={`${match.email} · ${match.contactId}`}
          actions={<Button type="button" size="small" variant={picked?.contactId === match.contactId ? "primary" : "secondary"} onClick={() => pick(match)}>{picked?.contactId === match.contactId ? "Picked" : "Pick"}</Button>} />)}</ItemGroup>
      </div>}
      {picked && <div className="fxp-stack import-email-card">
        <Item variant="outline" icon="user" title={picked.name} description={<>
          {picked.email} · <code className="import-id">{picked.contactId}</code><br />
          Tags: {picked.tags.length ? picked.tags.join(", ") : "none"}
          {picked.currentStatus && <> · Already a player: {statusLabels[picked.currentStatus]}</>}
        </>} />
        {!picked.currentStatus && <FormField label="Status" help="Pick the status the player starts with. Nothing is proposed from GHL."><Dropdown name="status" options={STATUS_OPTIONS} placeholder="Choose a status" value={status} onChange={value => setStatus(value as PlayerStatus)} /></FormField>}
        <ActionStack notice={<>{applyError && <Alert tone="error">{applyError}</Alert>}{result && <Alert tone="success">{result.message}{accountsText(result)} <NavLink className="link" href={`/players/${encodeURIComponent(result.contactId)}`}>Open Player Detail</NavLink></Alert>}</>}>
          <Button type="button" icon={picked.currentStatus ? "renew" : "user-plus"} loading={applying} disabled={!!result || (!picked.currentStatus && !status)} onClick={() => void apply()}>{picked.currentStatus ? "Refresh list columns" : "Add player"}</Button>
        </ActionStack>
      </div>}
    </Card>
  );
}

type Backfill = { dryRun: boolean; accountsCreated: number; accountsSkipped: SkipCounts; pending: number };
type InviteRun = { sent: number; notSent: number; refused: number; failed: number; notConfigured: number; remaining: number };

/** The Create accounts and Check counts result (issue #486). */
export const backfillText = (report: Backfill) => report.dryRun
  ? `Check only, nothing changed: ${plural(report.accountsCreated, "account")} would be created and ${report.pending} existing ${report.pending === 1 ? "account is" : "accounts are"} waiting for an invite. Skipped: ${skipText(report.accountsSkipped)}.`
  : `Accounts created: ${report.accountsCreated}. No invites sent. Waiting for an invite: ${report.pending}. Skipped: ${skipText(report.accountsSkipped)}.`;

/** The Send invites result (issue #486): sent, failed and remaining. */
export const inviteText = (run: InviteRun) => {
  const notSent = run.notSent + run.refused + run.notConfigured;
  return `Invites sent: ${run.sent}. Failed: ${run.failed}${run.failed ? " (use Resend invite in Users)" : ""}.${notSent ? ` Not sent: ${notSent}.` : ""} Remaining: ${run.remaining}${run.remaining ? ", press again to send the next batch" : ""}.`;
};

/**
 * Player accounts (plan 0097, issue #486): imported players get a password-less account and no email. Check counts changes nothing; Create accounts makes the missing
 * accounts and sends nothing; Send invites emails the one-time set-password link to at most 25 accounts per press, behind a confirm with the pending count.
 */
function PlayerAccountsCard() {
  const [busy, setBusy] = useState<"" | "dry" | "create" | "count" | "send">(""), [error, setError] = useState(""), [notice, setNotice] = useState<{ tone: "info" | "success"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"" | "create" | "send">(""), [pending, setPending] = useState<number | null>(null);
  async function backfill(dryRun: boolean) {
    setBusy(dryRun ? "dry" : "create"); setError("");
    try { const report = await postJson<Backfill>("/api/players/import/accounts", { dryRun }, "The player accounts could not be checked. Try again."); setNotice({ tone: dryRun ? "info" : "success", text: backfillText(report) }); setConfirm(""); }
    catch (failure) { setError(messageOf(failure, "The player accounts could not be checked. Try again.")); }
    finally { setBusy(""); }
  }
  async function openSend() {
    setBusy("count"); setError(""); setNotice(null);
    try {
      const response = await fetch("/api/players/import/invites", { cache: "no-store" });
      if (!response.ok) throw new RequestError(await failureMessage(response, "The pending invites could not be counted. Try again."), response.status);
      setPending(((await response.json()) as { pending: number }).pending); setConfirm("send");
    } catch (failure) { setError(messageOf(failure, "The pending invites could not be counted. Try again.")); }
    finally { setBusy(""); }
  }
  async function send() {
    setBusy("send"); setError("");
    try { setNotice({ tone: "success", text: inviteText(await postJson<InviteRun>("/api/players/import/invites", {}, "The invites could not be sent. Try again.")) }); setConfirm(""); }
    catch (failure) { setError(messageOf(failure, "The invites could not be sent. Try again.")); }
    finally { setBusy(""); }
  }
  return (
    <Card>
      <CardHeader title="Player accounts" />
      <div className="fxp-stack">
        <p className="muted">Imported players get a portal account without a password. The import sends no email. Check the counts first; it changes nothing. Create accounts gives players imported earlier an account and sends nothing. Send invites emails a one-time link to set a password, at most 25 per press.</p>
        <ActionStack notice={<>{error && !confirm && <Alert tone="error">{error}</Alert>}{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</>}>
          <Button type="button" variant="secondary" icon="eye" loading={busy === "dry"} disabled={!!busy} onClick={() => void backfill(true)}>Check counts</Button>
          <Button type="button" variant="secondary" icon="user-plus" disabled={!!busy} onClick={() => { setError(""); setConfirm("create"); }}>Create accounts</Button>
          <Button type="button" icon="paper-plane" loading={busy === "count"} disabled={!!busy} onClick={() => void openSend()}>Send invites</Button>
        </ActionStack>
      </div>
      {confirm === "create" && <ConfirmModal open title="Create accounts" confirmLabel="Create accounts" busy={busy === "create"} error={error}
        description="Creates an account without a password for every imported player who qualifies. No email is sent. Existing accounts are not changed."
        onConfirm={() => void backfill(false)} onClose={() => { setConfirm(""); setError(""); }} />}
      {confirm === "send" && pending !== null && <ConfirmModal open title="Send invites" confirmLabel={`Send ${Math.min(pending, 25)} ${Math.min(pending, 25) === 1 ? "invite" : "invites"}`} busy={busy === "send"} error={error} confirmDisabled={pending === 0}
        description={pending === 0 ? "No accounts are waiting for an invite." : `${plural(pending, "account")} ${pending === 1 ? "is" : "are"} waiting for an invite. This press emails ${Math.min(pending, 25)} of them a one-time link to set their password. Nobody gets a second invite.`}
        onConfirm={() => void send()} onClose={() => { setConfirm(""); setError(""); }} />}
    </Card>
  );
}

type LaunchState = { mode: LaunchMode; finished: number; total: number; pilots: number };
/** "X of Y finished" (issue #478): imported player logins that completed /launch, of all imported player logins. */
export const launchCountText = (state: Pick<LaunchState, "finished" | "total">) => `${state.finished} of ${state.total} finished`;
const MODE_OPTIONS = LAUNCH_MODES.map(value => ({ value, label: LAUNCH_MODE_LABELS[value] }));
/** What each launch mode does (issue #503), under the mode control and in its confirm. */
export const LAUNCH_MODE_HELP: Record<LaunchMode, string> = {
  off: "Closed: /launch shows Opens soon and sends nothing.",
  pilot: "Pilot: only the players ticked below can get a code. Everyone else sees Account activation opens soon.",
  everyone: "Everyone: every imported player without a password can get a code.",
};
const MODE_CONFIRM: Record<LaunchMode, string> = {
  off: "The page will show Opens soon. Codes already sent stop working until it opens again.",
  pilot: "Only the ticked players can ask for a 6-digit code. Every other email gets Account activation opens soon.",
  everyone: "Every imported player without a password can ask for a 6-digit code by email and set their password.",
};

/**
 * Account activation (issues #478, #503), next to Player accounts: the /launch mode Off / Pilot / Everyone (admins only, behind a confirm), how many imported players finished it,
 * and the Pilot pick list. While it is Off, /launch shows "Opens soon" and its APIs refuse every request.
 */
function LaunchCard() {
  const [state, setState] = useState<LaunchState | null>(null), [error, setError] = useState(""), [confirm, setConfirm] = useState<LaunchMode | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/players/import/launch", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The launch mode could not be loaded."));
      const next = await response.json() as LaunchState;
      if (live) setState(next);
    }).catch((failure: unknown) => { if (live) setError(messageOf(failure, "The launch mode could not be loaded.")); });
    return () => { live = false; };
  }, []);
  async function change(mode: LaunchMode) {
    setBusy(true); setError("");
    try { setState(await postJson<LaunchState>("/api/players/import/launch", { mode }, "The launch mode could not be changed. Try again.")); setConfirm(null); }
    catch (failure) { setError(messageOf(failure, "The launch mode could not be changed. Try again.")); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <CardHeader title="Account activation" />
      <div className="fxp-stack">
        <p className="muted">Imported players activate their account at <NavLink className="link" href="/launch">/launch</NavLink>: they enter their email, get a 6-digit code (it works for {CODE_TTL_MINUTES} minutes) and set a password.</p>
        {state && <>
          <FormField label="Launch mode" help={LAUNCH_MODE_HELP[state.mode]}>
            <SegmentedControl label="Launch mode" options={MODE_OPTIONS} value={state.mode} clearable={false} disabled={busy} onChange={next => { if (next && next !== state.mode) { setError(""); setConfirm(next); } }} />
          </FormField>
          <StatBand items={[{ label: "Activated", value: launchCountText(state), tone: state.finished > 0 ? 2 : undefined }, { label: "Pilot players", value: String(state.pilots) }]} />
        </>}
        {!state && !error && <p className="muted" role="status">Loading…</p>}
        {error && confirm === null && <Alert tone="error">{error}</Alert>}
        {state && <PilotPickList onCount={pilots => setState(current => current && { ...current, pilots })} />}
      </div>
      {confirm !== null && <ConfirmModal open title={`Set launch mode to ${LAUNCH_MODE_LABELS[confirm]}`} confirmLabel={`Set to ${LAUNCH_MODE_LABELS[confirm]}`} busy={busy} error={error}
        description={MODE_CONFIRM[confirm]} onConfirm={() => void change(confirm)} onClose={() => { setConfirm(null); setError(""); }} />}
    </Card>
  );
}

type PilotRow = { contactId: string; name: string; email: string | null; status: string; picked: boolean; activated: boolean; hasAccount: boolean };
const PILOT_PAGE = 50;
/** One line under a player in the pick list: email, status and where they are with /launch. */
export const pilotRowText = (row: Pick<PilotRow, "email" | "status" | "activated" | "hasAccount">) =>
  [row.email ?? "No email", statusLabels[row.status as PlayerStatus] ?? row.status, row.activated ? "Activated" : row.hasAccount ? "Not activated yet" : "No account yet"].join(" · ");

/**
 * The Pilot pick list (issue #503, decision 5): every imported player with a tick, ticked first. A tick saves at once (`PUT /api/players/[id]/pilot`, audited). Search by name or
 * email; "Ticked only" narrows to the pilot. Shows 50 at a time. The same tick is on Player Detail.
 */
function PilotPickList({ onCount }: { onCount: (pilots: number) => void }) {
  const [rows, setRows] = useState<PilotRow[] | null>(null), [error, setError] = useState(""), [search, setSearch] = useState(""), [only, setOnly] = useState(false);
  const [saving, setSaving] = useState(""), [limit, setLimit] = useState(PILOT_PAGE), [notice, setNotice] = useState("");
  useEffect(() => {
    let live = true;
    fetch("/api/players/import/launch/pilots", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The pilot list could not be loaded."));
      const next = (await response.json() as { players: PilotRow[] }).players;
      if (live) setRows(next);
    }).catch((failure: unknown) => { if (live) setError(messageOf(failure, "The pilot list could not be loaded.")); });
    return () => { live = false; };
  }, []);
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (rows ?? []).filter(row => (!only || row.picked) && (!needle || row.name.toLowerCase().includes(needle) || (row.email ?? "").toLowerCase().includes(needle)));
  }, [rows, search, only]);
  async function tick(row: PilotRow, picked: boolean) {
    setSaving(row.contactId); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(row.contactId)}/pilot`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ picked }) });
      if (!response.ok) throw new Error(await failureMessage(response, "The pilot tick could not be saved. Try again."));
      const next = (rows ?? []).map(item => item.contactId === row.contactId ? { ...item, picked } : item);
      setRows(next); onCount(next.filter(item => item.picked).length);
      setNotice(`${row.name} ${picked ? "ticked for" : "unticked from"} the pilot.`);
    } catch (failure) { setError(messageOf(failure, "The pilot tick could not be saved. Try again.")); }
    finally { setSaving(""); }
  }
  const picked = rows?.filter(row => row.picked).length ?? 0;
  return (
    <section className="fxp-stack launch-pilots" aria-labelledby="launch-pilots-title">
      <h3 className="section-title" id="launch-pilots-title">Pilot players</h3>
      <p className="muted">Tick the players who may activate while the mode is Pilot. Unticking does not cancel a code already sent; their next Send code is refused.</p>
      {!rows && !error && <p className="muted" role="status">Loading…</p>}
      {rows && <>
        <div className="launch-pilots__filters">
          <SearchField label="Search players" placeholder="Search by name or email" value={search} onChange={value => { setSearch(value); setLimit(PILOT_PAGE); }} shortcut={null} />
          <Checkbox compact label={`Ticked only (${picked})`} checked={only} onChange={event => { setOnly(event.currentTarget.checked); setLimit(PILOT_PAGE); }} />
        </div>
        {shown.length === 0 ? <p className="muted">{only ? "No players are ticked yet." : "No players match."}</p> : (
          <ul className="launch-pilots__list">
            {shown.slice(0, limit).map(row => <li key={row.contactId}>
              <Checkbox compact label={row.name} description={pilotRowText(row)} checked={row.picked} disabled={saving === row.contactId} aria-label={`Pilot: ${row.name}`}
                onChange={event => void tick(row, event.currentTarget.checked)} />
            </li>)}
          </ul>
        )}
        {shown.length > limit && <ActionStack><Button type="button" variant="secondary" size="small" icon="chevron" onClick={() => setLimit(value => value + PILOT_PAGE)}>Show more ({shown.length - limit} left)</Button></ActionStack>}
      </>}
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <p className="muted" role="status">{notice}</p>}
    </section>
  );
}

/** The contacts whose CV import failed, each with a link to Player Detail, where Attach approved CV is one click away. */
function FailedCvList({ failures }: { failures: CvImportFailed[] }) {
  if (!failures.length) return null;
  return (
    <div className="fxp-stack">
      <p className="muted">{plural(failures.length, "player")} still {failures.length === 1 ? "needs" : "need"} a CV attached by hand:</p>
      <ul className="cv-import-failures">
        {failures.map(item => <li key={item.contactId}><NavLink className="link" href={`/players/${encodeURIComponent(item.contactId)}`}>{item.name}</NavLink> <span className="muted">{CV_IMPORT_FAILURE_LABEL[item.reason]}</span></li>)}
      </ul>
    </div>
  );
}

/**
 * Import approved CVs (issue #488): existing players' approved CV from the GHL "Approved CV Link" becomes their approved CV in the portal. Check counts changes nothing; Import
 * approved CVs imports at most 25 per press behind a confirm. No email or notice goes to anyone. Failed players get Attach approved CV in CV Review.
 */
function ApprovedCvImportCard() {
  const [busy, setBusy] = useState<"" | "dry" | "run">(""), [error, setError] = useState(""), [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "success"; text: string } | null>(null), [failures, setFailures] = useState<CvImportFailed[]>([]);
  async function run(dryRun: boolean) {
    setBusy(dryRun ? "dry" : "run"); setError("");
    try {
      const report = await postJson<CvImportReport>("/api/players/import/cvs", { dryRun }, "The CVs could not be imported. Try again.");
      setNotice(report.dryRun ? { tone: "info", text: cvCountsText(report.counts) } : { tone: "success", text: cvRunText(report) });
      setFailures(report.failures); setConfirm(false);
    } catch (failure) { setError(messageOf(failure, "The CVs could not be imported. Try again.")); }
    finally { setBusy(""); }
  }
  return (
    <Card>
      <CardHeader title="Approved CVs" />
      <div className="fxp-stack">
        <p className="muted">Imports each player's approved CV from the GHL Approved CV Link, for players with no CV in the portal yet. Google Drive and Google Docs links shared publicly, and PDFs on GHL file storage, are imported; other links need Attach approved CV. Check the counts first; it changes nothing. Each press imports at most {CV_IMPORT_BATCH}. Existing CVs are never replaced, and no email or notice is sent.</p>
        <ActionStack notice={<>{error && !confirm && <Alert tone="error">{error}</Alert>}{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</>}>
          <Button type="button" variant="secondary" icon="eye" loading={busy === "dry"} disabled={!!busy} onClick={() => void run(true)}>Check counts</Button>
          <Button type="button" icon="file-pdf" disabled={!!busy} onClick={() => { setError(""); setConfirm(true); }}>Import approved CVs</Button>
        </ActionStack>
        <FailedCvList failures={failures} />
      </div>
      {confirm && <ConfirmModal open title="Import approved CVs" confirmLabel="Import approved CVs" busy={busy === "run"} error={error}
        description={`Fetches up to ${CV_IMPORT_BATCH} approved CVs from GHL and approves them in the portal. Players who already have a CV are not changed. No email or notice is sent.`}
        onConfirm={() => void run(false)} onClose={() => { setConfirm(false); setError(""); }} />}
    </Card>
  );
}
