"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ActionStack, Alert, Button, Card, CardHeader, Checkbox, ConfirmModal, DataTable, Dropdown, FormField, Input, Item, ItemGroup, RecordDataTable, SearchField, SegmentedControl, StatBand, StatusBadge, UploadDropzone } from "@fxp/design-system";
import type { DataTableColumn, StatusTone } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { PlayerSyncCard } from "./player-sync-card";
import { LaunchReadinessCard } from "./launch-readiness-card";
import { readLarkWorkbook } from "@/lib/lark-sheet";
import type { Grid, LarkWorkbook } from "@/lib/lark-sheet";
import { applyRequest, choiceOf, EMAIL_NO_CONTACT, EMAIL_OTHER_TYPE, confirmSummary, isWritable, larkTabLabels, LARK_TABS, PLAYER_STATUSES, statusLabels, syncWillAdd, unappliedLabels, warningLabels } from "@/lib/player-import";
import type { ImportPreview, LarkInput, PlayerStatus, PreviewAction, PreviewRow, RowChoice } from "@/lib/player-import";
import { SyncHistoryCard } from "./sync-history-card";
import { CODE_TTL_MINUTES, LAUNCH_MODES, LAUNCH_MODE_LABELS } from "@/lib/launch";
import type { LaunchMode } from "@/lib/launch";
import { CV_IMPORT_BATCH, CV_IMPORT_FAILURE_LABEL, cvCountsText, cvRunText } from "@/lib/cv-ghl-import";
import type { CvImportFailed, CvImportReport } from "@/lib/cv-ghl-import";

/**
 * Players › Import from GHL (plan 0083, PR A). Before the seed: the Lark upload and the seed preview. After it: who seeded and when, the import without Lark, and import
 * by email; at the bottom, the sync history. The preview is stateless: the admin's choices stay in the browser until Confirm sends them. Built from the design system; notices sit under their button.
 */
type ImportState = { seeded: boolean; seed: { appliedAt: string; appliedBy: string } | null };
/** The accounts part of a report (plan 0097, issue #486): password-less invited accounts; an import sends no invites. */
type SkipCounts = Record<"no_email" | "invalid_email" | "shared_email" | "has_account" | "guard", number>;
type AccountPart = { accountsCreated?: number; accountsSkipped?: SkipCounts; accountsError?: true };
type Report = { added: number; refreshed: number; alreadyAdded: string[]; skipped: number; copied?: number; copyTotal?: number } & AccountPart;
const SKIP_LABELS: Record<keyof SkipCounts, string> = { no_email: "no email", invalid_email: "invalid email", shared_email: "email shared with another player", has_account: "already has an account", guard: "not allowed by the staging mail guard" };
const skipText = (skipped: SkipCounts) => { const parts = (Object.keys(SKIP_LABELS) as (keyof SkipCounts)[]).filter(key => skipped[key] > 0).map(key => `${skipped[key]} ${SKIP_LABELS[key]}`); return parts.length ? parts.join(", ") : "none"; };
/** The accounts sentence under an import result, or "" when the report has none. */
export const accountsText = (part: AccountPart) => part.accountsError ? " Player accounts could not be created; use Create accounts below."
  : part.accountsCreated === undefined ? "" : ` Accounts created: ${part.accountsCreated}. No invites sent. Skipped: ${skipText(part.accountsSkipped!)}.`;

const ACTION_LABELS: Record<PreviewAction, string> = { new: "New", refresh: "Refresh", no_change: "No change", skip: "Skip: not in a list" };
const ACTION_TONES: Record<PreviewAction, StatusTone> = { new: "success", refresh: "info", no_change: "neutral", skip: "warning" };
const STATUS_OPTIONS = PLAYER_STATUSES.map(value => ({ value, label: statusLabels[value] }));
const MATCH_FILTERS = [{ value: "exact", label: "Exact" }, { value: "possible", label: "Possible" }, { value: "lark_none", label: "No Lark row" }] as const;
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

/** The Lark .xlsx, parsed in the browser with SheetJS CE (decision 11); only the needed columns are kept. */
async function readLarkFile(file: File): Promise<LarkWorkbook> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", dense: true });
  const sheets: Record<string, Grid> = Object.fromEntries(workbook.SheetNames.map(name => [name, XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: "", raw: false, blankrows: false })]));
  return readLarkWorkbook(sheets);
}

export function PlayerImportPage() {
  const [state, setState] = useState<ImportState | null>(null), [stateError, setStateError] = useState(""), [reload, setReload] = useState(0), [runs, setRuns] = useState(0);
  const [files, setFiles] = useState<File[]>([]), [problems, setProblems] = useState<string[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [report, setReport] = useState<{ seed: boolean; report: Report } | null>(null), [skipped, setSkipped] = useState<{ ignored: number; unknownStatuses: string[] } | null>(null);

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
    setBusy(true); setError(""); setProblems([]); setReport(null); setPreview(null); setSkipped(null);
    try {
      let lark: LarkInput | undefined;
      if (!state?.seeded) {
        if (!files[0]) throw new Error("Choose the Lark sheet first.");
        const read = await readLarkFile(files[0]).catch(() => ({ missing: ["The file could not be read as an Excel workbook."] }));
        if ("missing" in read) { setProblems(read.missing); return; }
        lark = read.lark;
        if (read.ignored) setSkipped({ ignored: read.ignored, unknownStatuses: read.unknownStatuses });
      }
      setPreview(await postJson<ImportPreview>("/api/players/import/preview", lark ? { lark } : {}, "The preview could not be built. Try again."));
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
        <CardHeader title={state.seeded ? "Import from GHL" : "Seed Players from the Lark sheet"} />
        <div className="fxp-stack">
          {state.seeded
            ? <p>Seeded on {when(state.seed!.appliedAt)} by {state.seed!.appliedBy}. The Lark sheet is not read again. An import adds GHL players that are not in the portal yet and refreshes the list columns of existing ones; it never changes a status.</p>
            : <>
              <p>The seed runs once. It reads every player-type contact in GHL, takes the starting statuses from the Lark sheet (tabs Sheet1, Active, Paused &amp; Completed, and Onboarding) and shows a preview. Nothing is written until you confirm.</p>
              <UploadDropzone label="Lark sheet" accept={XLSX_ACCEPT} typeLabel="Excel workbook (.xlsx)" maxBytes={10 * 1024 * 1024} help="The .xlsx export of From GHL players. It is read in this browser; only names, contact ids and statuses are sent." value={files} onChange={next => { setFiles(next); setProblems([]); }} singleFileName disabled={busy} />
            </>}
          <ActionStack notice={<>
            {problems.length > 0 && <Alert tone="error" title="The sheet can&apos;t be used yet"><ul className="import-problems">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul></Alert>}
            {skipped && <Alert tone="warning" title="Rows ignored">{plural(skipped.ignored, "row")} ignored (no name or unknown status).{skipped.unknownStatuses.length > 0 && ` Statuses not recognised: ${skipped.unknownStatuses.join(", ")}.`}</Alert>}
            {error && <Alert tone="error">{error}</Alert>}
            {report && <Alert tone="success" title="Import done">{reportText(report.seed, report.report)} Running the same import again is safe. <Link className="link" href="/players">Open Players</Link></Alert>}
          </>}>
            <Button type="button" icon="eye" loading={busy} disabled={!state.seeded && !files.length} onClick={() => void runPreview()}>{state.seeded ? "Preview import" : "Preview seed"}</Button>
          </ActionStack>
        </div>
      </Card>
      {preview && <ImportPreviewPanel key={JSON.stringify(preview.counts)} preview={preview} onApplied={applied => { setReport({ seed: preview.seed, report: applied }); setPreview(null); setFiles([]); setReload(value => value + 1); }} onStale={message => { setPreview(null); setFiles([]); setError(message); setReload(value => value + 1); }} />}
      {state.seeded && <EmailImportCard />}
      {state.seeded && <PlayerAccountsCard />}
      {state.seeded && <LaunchReadinessCard />}
      {state.seeded && <LaunchCard />}
      {state.seeded && <ApprovedCvImportCard />}
      {/* Sibling keys are prefixed: two bare counters both start at 0 and collide (plan 0084 retro, bug 1). */}
      <PlayerSyncCard key={`sync-${reload}`} seeded={state.seeded} onRun={() => setRuns(value => value + 1)} />
      {/* Always last on the page, below Last sync: every sync run, newest first. Read only. Sync now reloads it. */}
      <SyncHistoryCard key={`history-${runs}`} />
    </div>
  );
}

const reportText = (seed: boolean, report: Report) =>
  `${seed ? "Seed applied" : "Import applied"}: ${plural(report.added, "player")} added, ${report.refreshed} refreshed, ${report.alreadyAdded.length} already added by someone else (status kept), ${report.skipped} not written.${accountsText(report)}${report.copyTotal !== undefined && (report.copied ?? 0) < report.copyTotal ? ` Copied ${report.copied ?? 0} of ${report.copyTotal} GHL contacts; run Sync now to copy the rest.` : ""}`;

/** The preview table, its counts and filters, the Lark rows not applied (seed), and Confirm with its dialog and report. */
function ImportPreviewPanel({ preview, onApplied, onStale }: { preview: ImportPreview; onApplied: (report: Report) => void; onStale: (message: string) => void }) {
  const [choices, setChoices] = useState<Map<string, RowChoice>>(new Map());
  const [action, setAction] = useState<PreviewAction | "">(""), [match, setMatch] = useState<(typeof MATCH_FILTERS)[number]["value"] | "">(""), [search, setSearch] = useState("");
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState<number>(PAGE_SIZES[1]);
  const [confirming, setConfirming] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const choose = (row: PreviewRow, patch: Partial<RowChoice>) => setChoices(current => new Map(current).set(row.contactId, { ...choiceOf(row, current), ...patch }));
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return preview.rows.filter(row => (!action || row.action === action) && (!match || (match === "lark_none" ? !row.lark : row.lark?.match === match)) && (!q || row.name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q) || row.contactId.toLowerCase().includes(q)));
  }, [preview, action, match, search]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), shown = rows.slice((page - 1) * pageSize, page * pageSize);
  const selected = useMemo(() => new Set(preview.rows.filter(row => isWritable(row) && choiceOf(row, choices).selected).map(row => row.contactId)), [preview, choices]);
  const summary = confirmSummary(preview, choices);
  const missingStatus = preview.rows.filter(row => row.currentStatus === null && isWritable(row) && choiceOf(row, choices).selected && !choiceOf(row, choices).status).length;

  const columns: DataTableColumn<PreviewRow>[] = [
    { key: "contact", header: "Contact ID", render: row => <code className="import-id">{row.contactId}</code> },
    { key: "name", header: "GHL name and email", render: row => <span className="import-person"><strong>{row.name}</strong><span className="muted">{row.email || "No email"}</span></span> },
    { key: "current", header: "Current status", render: row => row.currentStatus ? statusLabels[row.currentStatus] : <StatusBadge tone="info">New</StatusBadge> },
    { key: "status", header: "New status", render: row => row.currentStatus || !isWritable(row) ? (row.currentStatus ? statusLabels[row.currentStatus] : dash)
      : <Dropdown aria-label={`Status for ${row.name}`} options={STATUS_OPTIONS} placeholder="Choose a status" value={choiceOf(row, choices).status ?? ""} onChange={value => choose(row, { status: value as PlayerStatus, selected: true })} /> },
    { key: "action", header: "Action", render: row => <StatusBadge tone={ACTION_TONES[row.action]}>{ACTION_LABELS[row.action]}</StatusBadge> },
    { key: "warnings", header: "Warnings", render: row => {
      const excluded = isWritable(row) && !choiceOf(row, choices).selected, list = [...row.warnings.map(warning => warningLabels[warning]), ...(excluded && syncWillAdd(row) ? ["The next sync will add this"] : [])];
      return list.length ? <span className="import-badges">{list.map(text => <StatusBadge key={text} tone={text === "Not in GHL" ? "danger" : "warning"}>{text}</StatusBadge>)}</span> : dash;
    } },
    ...(preview.seed ? [{ key: "lark", header: "Lark", render: (row: PreviewRow) => row.lark
      ? <span className="import-person"><span>{row.lark.name}: {statusLabels[row.lark.status]}</span><span className="muted">{larkTabLabels[row.lark.tab]} · {row.lark.match === "exact" ? "exact match" : "possible match, check it"}{row.lark.details ? ` · ${row.lark.details}` : ""}</span></span> : dash }] : []),
  ];

  async function confirm() {
    setBusy(true); setError("");
    try { onApplied(await postJson<Report>("/api/players/import/apply", applyRequest(preview, choices), "The import could not be written. Try again.")); }
    catch (failure) {
      const message = messageOf(failure, "The import could not be written. Try again.");
      // A 409 means the preview is stale: it closes, and the reason moves under the Preview button.
      if (failure instanceof RequestError && failure.status === 409) onStale(message); else setError(message);
    }
    finally { setBusy(false); }
  }

  const { actions, matches } = preview.counts;
  return (
    <>
      <Card className="users-table-card">
        <CardHeader title={preview.seed ? "Seed preview" : "Import preview"} />
        <div className="fxp-stack">
          <StatBand items={(Object.keys(actions) as PreviewAction[]).map(key => ({ label: ACTION_LABELS[key], value: String(actions[key]) }))} />
          {matches && <p className="muted">Lark matches. {LARK_TABS.map(tab => `${larkTabLabels[tab]}: ${matches[tab].exact} exact, ${matches[tab].possible} possible, ${matches[tab].ambiguous} ambiguous, ${matches[tab].none} no match`).join(". ")}.</p>}
          <p className="muted">Excluding a row only affects this import: the scheduled sync still adds a contact the GHL rule puts in a tab. To keep one out for good, before the next sync take it out of the GHL rule in GHL (remove pro_pathway and program_completed, clear a Program Status of Pause or Paused) or change its contact type. A contact the sync adds also gets an invited account, with no email sent.</p>
        </div>
        <RecordDataTable label="Import preview" columns={columns} rows={shown} rowKey={row => row.contactId}
          toolbarStart={<div className="fxp-row">
            <SegmentedControl label="Filter by action" value={action} onChange={value => { setAction(value); setPage(1); }} options={(Object.keys(actions) as PreviewAction[]).map(key => ({ value: key, label: `${ACTION_LABELS[key].replace(": not in a list", "")} (${actions[key]})` }))} />
            {preview.seed && <SegmentedControl label="Filter by Lark match" value={match} onChange={value => { setMatch(value); setPage(1); }} options={MATCH_FILTERS} />}
          </div>}
          search={search} onSearchChange={value => { setSearch(value); setPage(1); }} searchPlaceholder="Name, email or contact ID"
          selectable isRowSelectable={isWritable} selectedKeys={selected} onSelectionChange={keys => setChoices(current => {
            const next = new Map(current);
            for (const row of shown) if (isWritable(row)) next.set(row.contactId, { ...choiceOf(row, current), selected: keys.has(row.contactId) });
            return next;
          })}
          page={page} pages={pages} total={rows.length} onPageChange={setPage} pageSize={pageSize} pageSizeOptions={PAGE_SIZES} onPageSizeChange={size => { setPageSize(size); setPage(1); }}
          recordNoun={["contact", "contacts"]} emptyMessage="No contacts match these filters." />
        <ActionStack notice={missingStatus > 0 && <Alert tone="warning" title="Rows without status">{plural(missingStatus, "included row")} {missingStatus === 1 ? "has" : "have"} no status and will not be added. Choose a status, or leave {missingStatus === 1 ? "it" : "them"} out.</Alert>}>
          <Button type="button" icon="check" onClick={() => { setError(""); setConfirming(true); }}>Confirm {preview.seed ? "seed" : "import"}</Button>
        </ActionStack>
      </Card>
      {preview.seed && preview.unapplied.length > 0 && <Card>
        <CardHeader title={`Lark rows not applied (${preview.unapplied.length})`} />
        <p className="muted">These rows did not resolve to one GHL contact. They don&apos;t block the seed. Find the right contact with the search above and set its status there.</p>
        <DataTable>
          <thead><tr><th scope="col">Lark name</th><th scope="col">Tab</th><th scope="col">Lark status</th><th scope="col">Why</th><th scope="col">Candidates</th></tr></thead>
          <tbody>{preview.unapplied.map((row, index) => <tr key={`${row.tab}-${row.name}-${index}`}>
            <td>{row.name}{row.details && <div className="muted">{row.details}</div>}</td><td>{larkTabLabels[row.tab]}</td><td>{statusLabels[row.status]}</td>
            <td>{unappliedLabels[row.reason]}</td>
            <td>{row.candidates.length ? row.candidates.map(candidate => <div key={candidate.contactId}><code className="import-id">{candidate.contactId}</code> {candidate.name}{candidate.email ? `, ${candidate.email}` : ""}</div>) : dash}</td>
          </tr>)}</tbody>
        </DataTable>
      </Card>}
      {confirming && <ConfirmModal open size="lg" title={preview.seed ? "Apply the one-time seed" : "Confirm import"} confirmLabel={preview.seed ? "Apply seed" : "Import"} busy={busy} error={error}
        description={preview.seed ? "This is the one-time seed: it can't be run again, and no import can change these statuses later. Staff change them with the Players actions." : "New players are added with the status you chose. Existing players keep their status; only their name, email and list columns are refreshed."}
        onConfirm={() => void confirm()} onClose={() => setConfirming(false)}>
        {preview.seed && summary.added === 0 && <Alert tone="error" title="No player will be added">Applying still uses up the one-time seed. Later players come only from imports and the scheduled sync.</Alert>}
        <ItemGroup>
          <Item size="sm" icon="user-plus" title={`${plural(summary.added, "player")} added`} />
          <Item size="sm" icon="renew" title={`${summary.refreshed} refreshed`} />
          <Item size="sm" icon="x-circle" title={`${summary.excluded} excluded`} description={summary.syncWillAdd ? `The next sync will add ${summary.syncWillAdd} of them anyway.` : undefined} />
          {preview.seed && <Item size="sm" icon="warning" title={`${plural(summary.unapplied, "Lark row")} not applied`} />}
        </ItemGroup>
      </ConfirmModal>}
    </>
  );
}

type EmailMatch = { contactId: string; name: string; email: string; tags: string[]; ghlStatus: PlayerStatus | null; currentStatus: PlayerStatus | null };
type EmailResult = { contactId: string; name: string; outcome: "added" | "refreshed" | "already_added"; status: PlayerStatus; message: string } & AccountPart;

/** Import by email (decision 14): find the player-type contact, check its card, then add it with a status or refresh it. */
function EmailImportCard() {
  const [email, setEmail] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [matches, setMatches] = useState<EmailMatch[]>([]), [picked, setPicked] = useState<EmailMatch | null>(null), [status, setStatus] = useState<PlayerStatus>("onboarding");
  const [result, setResult] = useState<EmailResult | null>(null), [applying, setApplying] = useState(false), [applyError, setApplyError] = useState("");
  const pick = (match: EmailMatch) => { setPicked(match); setStatus(match.ghlStatus ?? "onboarding"); setResult(null); setApplyError(""); };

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
        <p className="muted">Adds one player-type GHL contact, whatever its tags, without a full import. A contact that is already a player is only refreshed.</p>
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
          Tags: {picked.tags.length ? picked.tags.join(", ") : "none"} · GHL rule: {picked.ghlStatus ? statusLabels[picked.ghlStatus] : "not in a list"}
          {picked.currentStatus && <> · Already a player: {statusLabels[picked.currentStatus]}</>}
        </>} />
        {!picked.currentStatus && <FormField label="Status"><Dropdown name="status" options={STATUS_OPTIONS} value={status} onChange={value => setStatus(value as PlayerStatus)} /></FormField>}
        <ActionStack notice={<>{applyError && <Alert tone="error">{applyError}</Alert>}{result && <Alert tone="success">{result.message}{accountsText(result)} <Link className="link" href={`/players/${encodeURIComponent(result.contactId)}`}>Open Player Detail</Link></Alert>}</>}>
          <Button type="button" icon={picked.currentStatus ? "renew" : "user-plus"} loading={applying} disabled={!!result} onClick={() => void apply()}>{picked.currentStatus ? "Refresh list columns" : "Add player"}</Button>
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
        <p className="muted">Imported players activate their account at <Link className="link" href="/launch">/launch</Link>: they enter their email, get a 6-digit code (it works for {CODE_TTL_MINUTES} minutes) and set a password.</p>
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
        {failures.map(item => <li key={item.contactId}><Link className="link" href={`/players/${encodeURIComponent(item.contactId)}`}>{item.name}</Link> <span className="muted">{CV_IMPORT_FAILURE_LABEL[item.reason]}</span></li>)}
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
