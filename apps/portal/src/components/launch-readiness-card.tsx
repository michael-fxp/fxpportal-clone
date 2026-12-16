"use client";
import { useEffect, useState } from "react";
import { NavLink } from "./nav-link";
import { ActionStack, Alert, Button, Card, CardHeader, DataTable, StatBand } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { READINESS_COLUMN, READINESS_COUNTS, READINESS_HELP, READINESS_LABELS } from "@/lib/launch-readiness";
import type { ReadinessCount, ReadinessCounts, ReadinessRow } from "@/lib/launch-readiness";

/**
 * Issue #505 (epic #500, decision 9): Launch readiness on Players › Import from GHL, admins only. Live counts over migrated players (not new sign-ups); a count opens its
 * players, and Export CSV downloads that list. The counts, the list and the CSV come from one server read, so they always agree.
 */
type Summary = { total: number; counts: ReadinessCounts };
const ROWS_PAGE = 50;
const messageOf = (failure: unknown, fallback: string) => (failure instanceof Error ? failure.message : fallback);
/** Warning tone on a problem count above 0. */
const PROBLEMS: readonly ReadinessCount[] = ["missing", "shared_email", "bad_email", "owing", "unknown"];

export function LaunchReadinessCard() {
  const [summary, setSummary] = useState<Summary | null>(null), [error, setError] = useState(""), [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<ReadinessCount | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/players/import/readiness", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The readiness counts could not be loaded."));
      const next = await response.json() as Summary;
      if (live) { setSummary(next); setError(""); }
    }).catch((failure: unknown) => { if (live) setError(messageOf(failure, "The readiness counts could not be loaded.")); });
    return () => { live = false; };
  }, [reload]);
  const items = summary ? READINESS_COUNTS.map(count => ({
    label: READINESS_LABELS[count], value: String(summary.counts[count]), selected: selected === count,
    tone: PROBLEMS.includes(count) && summary.counts[count] > 0 ? 4 as const : undefined, onSelect: () => setSelected(current => current === count ? null : count),
  })) : [];
  return (
    <Card className="launch-readiness">
      <CardHeader title="Launch readiness" />
      <div className="fxp-stack">
        <p className="muted">Live counts over the {summary ? summary.total : ""} migrated players (imported from GHL, not new sign-ups). Select a count to see its players and export them as CSV.</p>
        {!summary && !error && <p className="muted" role="status">Loading…</p>}
        {summary && <StatBand label="Readiness counts" items={items} />}
        <ActionStack notice={error ? <Alert tone="error">{error}</Alert> : undefined}>
          <Button type="button" variant="secondary" size="small" icon="refresh" onClick={() => setReload(value => value + 1)}>Refresh counts</Button>
        </ActionStack>
        {selected && <ReadinessList key={`${selected}-${reload}`} count={selected} />}
      </div>
    </Card>
  );
}

/** One count's players, and Export CSV (audited). */
function ReadinessList({ count }: { count: ReadinessCount }) {
  const [rows, setRows] = useState<ReadinessRow[] | null>(null), [error, setError] = useState(""), [limit, setLimit] = useState(ROWS_PAGE);
  const [busy, setBusy] = useState(false), [exportError, setExportError] = useState("");
  useEffect(() => {
    let live = true;
    fetch(`/api/players/import/readiness?count=${count}`, { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error(await failureMessage(response, "The list could not be loaded."));
      const next = (await response.json() as { players: ReadinessRow[] }).players;
      if (live) setRows(next);
    }).catch((failure: unknown) => { if (live) setError(messageOf(failure, "The list could not be loaded.")); });
    return () => { live = false; };
  }, [count]);
  async function exportCsv() {
    setBusy(true); setExportError("");
    try {
      const response = await fetch("/api/players/import/readiness/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ count }) });
      if (!response.ok) throw new Error(await failureMessage(response, "The CSV could not be made. Try again."));
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "launch-readiness.csv";
      const url = URL.createObjectURL(await response.blob()), link = document.createElement("a");
      link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setExportError(messageOf(failure, "The CSV could not be made. Try again.")); }
    finally { setBusy(false); }
  }
  const titleId = `readiness-${count}-title`;
  return (
    <section className="fxp-stack launch-readiness__list" aria-labelledby={titleId}>
      <h3 className="section-title" id={titleId}>{READINESS_LABELS[count]}{rows ? ` (${rows.length})` : ""}</h3>
      <p className="muted">{READINESS_HELP[count]}</p>
      <ActionStack notice={exportError ? <Alert tone="error">{exportError}</Alert> : undefined}>
        <Button type="button" variant="secondary" size="small" icon="download" loading={busy} disabled={!rows?.length} onClick={() => void exportCsv()}>Export CSV</Button>
      </ActionStack>
      {!rows && !error && <p className="muted" role="status">Loading…</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {rows && (rows.length === 0 ? <p className="muted">No players in this count.</p> : <>
        <DataTable>
          <thead><tr><th scope="col">Player</th><th scope="col">Player ID</th><th scope="col">Email</th><th scope="col">Status</th><th scope="col">{READINESS_COLUMN[count]}</th></tr></thead>
          <tbody>{rows.slice(0, limit).map(row => <tr key={row.contactId}>
            <td><NavLink className="link" href={`/players/${encodeURIComponent(row.contactId)}`}>{row.name}</NavLink></td>
            <td>{row.playerId || <span className="muted">Pending</span>}</td><td>{row.email || <span className="muted">No email</span>}</td><td>{row.status}</td><td>{row.value}</td>
          </tr>)}</tbody>
        </DataTable>
        {rows.length > limit && <ActionStack><Button type="button" variant="secondary" size="small" icon="chevron" onClick={() => setLimit(value => value + ROWS_PAGE)}>Show more ({rows.length - limit} left)</Button></ActionStack>}
      </>)}
    </section>
  );
}
