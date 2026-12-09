"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, CheckboxGroup, Dropdown, FormField, Input, Modal, RecordDataTable, StatusBadge, Textarea } from "@fxp/design-system";
import { useLocalTable } from "@/hooks/use-local-table";
import {
  BANK_ARCHIVE_WARNING, BANK_CAPS, BANK_DEFAULT_FILTERS, BANK_FILTERS, BANK_PASSPORT_GROUPS, BANK_SORTS, BANK_STATUS_FILTERS, CLUB_NAME_WARNING, bankPositionsNote,
  bankPositionsText, bankPublishedLabel, bankSearchText, countryLabel, draftFromBank, looksLikeClub, passportGroupLabel, regionLabel,
} from "@/lib/opportunity-bank";
import type { BankRow } from "@/lib/opportunity-bank";
import { opportunityBody } from "@/lib/opportunities";
import type { OpportunityDraft, OpportunityStatus } from "@/lib/opportunities";
import { OpportunityFormModal } from "./opportunity-form";
import { COUNTRIES } from "@/lib/payment-plan";
import { POSITION_OPTIONS } from "@/lib/player-detail";
import { REGIONS } from "@/lib/regions";
import { failureMessage } from "@/lib/http";

type Draft = { country: string; league: string; positions: string[]; passportRule: string; passportGroup: string; pay: string; perks: string; requirements: string; timing: string };
const blank = (): Draft => ({ country: "", league: "", positions: [], passportRule: "", passportGroup: "not_stated", pay: "", perks: "", requirements: "", timing: "" });
const draftOf = (row: BankRow): Draft => ({
  country: row.country, league: row.league, positions: row.positions, passportRule: row.passportRule, passportGroup: row.passportGroup, pay: row.pay,
  perks: row.perks ?? "", requirements: row.requirements ?? "", timing: row.timing ?? "",
});
const bodyOf = (draft: Draft) => ({
  ...draft, league: draft.league.trim(), passportRule: draft.passportRule.trim(), pay: draft.pay.trim(),
  perks: draft.perks.trim() || null, requirements: draft.requirements.trim() || null, timing: draft.timing.trim() || null,
});
/** The first problem the server would also refuse, so the form says it before sending. Empty: the draft can be saved. */
export function draftProblem(draft: Draft): string {
  if (!draft.country) return "Choose the country.";
  if (!draft.league.trim()) return "Enter the league or tier.";
  if (!draft.passportRule.trim()) return "Enter the passport rule.";
  if (!draft.passportGroup) return "Choose the passport group.";
  if (!draft.pay.trim()) return "Enter the pay.";
  const long = ([["league", "league or tier"], ["passportRule", "passport rule"], ["pay", "pay"], ["perks", "perks"], ["requirements", "requirements"], ["timing", "timing"]] as const)
    .find(([key]) => draft[key].trim().length > BANK_CAPS[key]);
  return long ? `Keep the ${long[1]} to ${BANK_CAPS[long[0]]} characters.` : "";
}

/**
 * Issue #462: the Opportunity Bank, admins and Recruitment staff only. Recruitment's research on clubs that look for players, pay included. Search, five filters, sorting and
 * paging run in the browser over every row the server loaded. Add, edit, archive and restore; no delete. Never shown to players or partners.
 * Issue #482: "Publish to players" opens the Opportunities log's own form prefilled from the row (`draftFromBank`; pay is never copied) and saves a normal log row. The row
 * then shows "Published" with the opportunity's status and a link to the log; while that opportunity is open, Publish is off and Archive warns that it stays open.
 */
export function OpportunityBankPage({ rows }: { rows: BankRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState<{ row: BankRow; draft: OpportunityDraft; status: OpportunityStatus } | null>(null);
  const [archiving, setArchiving] = useState<BankRow | null>(null);
  const table = useLocalTable(rows, { text: bankSearchText, filters: BANK_FILTERS, initialFilters: BANK_DEFAULT_FILTERS, sorts: BANK_SORTS, initialSort: { key: "country", direction: "asc" }, pageSizes: [25, 50, 100] });
  const countries = [...new Set(rows.map(row => row.country))].map(code => ({ value: code, label: countryLabel(code) })).sort((a, b) => a.label.localeCompare(b.label));
  async function send(url: string, method: string, body: unknown) {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "This could not be saved. Try again.")); return false; }
      router.refresh(); return true;
    } catch { setError("We could not reach the server. Try again."); return false; }
    finally { setBusy(false); }
  }
  async function save() {
    if (!editing) return;
    const problem = draftProblem(editing.draft);
    if (problem) { setError(problem); return; }
    if (await send(editing.id ? `/api/opportunity-bank/${editing.id}` : "/api/opportunity-bank", editing.id ? "PATCH" : "POST", bodyOf(editing.draft))) setEditing(null);
  }
  async function publish() {
    if (!publishing) return;
    if (await send(`/api/opportunity-bank/${publishing.row.id}/publish`, "POST", { opportunity: opportunityBody(publishing.draft), status: publishing.status })) setPublishing(null);
  }
  /** Decision 12: archiving a row whose published opportunity is open asks first, with the warning; any other archive or restore goes straight through. */
  async function archive(row: BankRow) {
    if (!row.archived && row.published?.live) { setError(""); setArchiving(row); return; }
    await send(`/api/opportunity-bank/${row.id}`, "PATCH", { archived: !row.archived });
  }
  const setPublish = (patch: Partial<OpportunityDraft>) => { setError(""); setPublishing(current => current && { ...current, draft: { ...current.draft, ...patch } }); };
  const set = (patch: Partial<Draft>) => { setError(""); setEditing(current => current && { ...current, draft: { ...current.draft, ...patch } }); };
  const filter = (key: keyof typeof BANK_DEFAULT_FILTERS, label: string, all: string, options: readonly { value: string; label: string }[]) => (
    <FormField label={label}><Dropdown name={key} value={table.values[key] ?? ""} onChange={value => table.setValue(key, value)} options={all ? [{ value: "", label: all }, ...options] : options} /></FormField>
  );
  const sortable = { sortable: true } as const;
  return (
    <div className="admin-grid">
      <h1>Opportunity Bank</h1>
      <p className="muted">Recruitment&apos;s research on clubs looking for players, with pay. Staff only: never share it with players or partners. Archive a row that is no longer current.</p>
      <RecordDataTable label="Opportunity Bank" rows={table.rows} rowKey={row => row.id} recordNoun={["opportunity", "opportunities"]} stackOnMobile
        search={table.search} onSearchChange={table.onSearchChange} searchPlaceholder="Search country, league, pay, requirements"
        onAdd={() => { setError(""); setEditing({ id: null, draft: blank() }); }} addLabel="Add opportunity"
        filters={<>
          {filter("region", "Region", "All regions", REGIONS)}
          {filter("passportGroup", "Passport group", "All passport groups", BANK_PASSPORT_GROUPS)}
          {filter("position", "Position", "All positions", POSITION_OPTIONS)}
          {filter("country", "Country", "All countries", countries)}
          {filter("status", "Status", "", BANK_STATUS_FILTERS)}
        </>}
        activeFilters={table.activeFilters}
        sort={table.sort ?? undefined} onSortChange={table.onSortChange}
        page={table.page} pages={table.pages} total={table.total} onPageChange={table.onPageChange} pageSize={table.pageSize} pageSizeOptions={table.pageSizes} onPageSizeChange={table.onPageSizeChange}
        emptyMessage={rows.length ? "No opportunities match your search or filters." : "No opportunities yet."}
        columns={[
          { key: "country", header: "Country", ...sortable, render: row => countryLabel(row.country) },
          { key: "region", header: "Region", ...sortable, render: row => regionLabel(row.region) },
          { key: "league", header: "League or tier", ...sortable, render: row => row.league },
          { key: "positions", header: "Positions", render: row => bankPositionsText(row.positions) },
          { key: "passportRule", header: "Passport rule", render: row => row.passportRule },
          { key: "passportGroup", header: "Passport group", ...sortable, render: row => passportGroupLabel(row.passportGroup) },
          { key: "pay", header: "Pay", ...sortable, render: row => row.pay },
          { key: "perks", header: "Perks", render: row => row.perks ?? "" },
          { key: "requirements", header: "Requirements", render: row => row.requirements ?? "" },
          { key: "timing", header: "Timing", ...sortable, render: row => row.timing ?? "" },
          { key: "status", header: "Status", render: row => row.archived ? <StatusBadge>Archived</StatusBadge> : <StatusBadge tone="success">Active</StatusBadge> },
          { key: "published", header: "Players", render: row => row.published
            ? <a className="link" href="/opportunities" title="Open the Opportunities log"><StatusBadge tone={row.published.live ? "info" : undefined}>{bankPublishedLabel(row.published)}</StatusBadge></a>
            : <span className="muted">Not published</span> },
        ]}
        rowActions={row => <>
          {!row.archived && !row.published?.live && <Button size="small" icon="megaphone" disabled={busy}
            onClick={() => { setError(""); setPublishing({ row, draft: draftFromBank(row, new Date().toISOString().slice(0, 10)), status: "open" }); }}>Publish to players</Button>}
          <Button variant="secondary" size="small" disabled={busy} onClick={() => { setError(""); setEditing({ id: row.id, draft: draftOf(row) }); }}>Edit</Button>
          <Button variant="clear" size="small" disabled={busy} onClick={() => void archive(row)}>{row.archived ? "Restore" : "Archive"}</Button>
        </>} />
      {error && !editing && !publishing && !archiving && <Alert tone="error">{error}</Alert>}
      {publishing && (
        <OpportunityFormModal title={`Publish to players: ${countryLabel(publishing.row.country)} · ${publishing.row.league}`} draft={publishing.draft} onChange={setPublish}
          onCancel={() => setPublishing(null)} onSave={() => void publish()} busy={busy} error={error} saveLabel="Publish"
          status={publishing.status} onStatusChange={status => setPublishing(current => current && { ...current, status })}
          intro={<>
            <p className="muted">Publishing adds a row to the Opportunities log. Open shows it to live players now and alerts the players it fits. Pay is never shown to players: enter a salary only if players may see it. Later edits to the bank row do not change the published opportunity.</p>
            {bankPositionsNote(publishing.row) && <Alert tone="info">{bankPositionsNote(publishing.row)}</Alert>}
          </>} />
      )}
      {archiving && (
        <Modal open onClose={() => setArchiving(null)} title={`Archive: ${countryLabel(archiving.country)} · ${archiving.league}`}
          footer={<><Button variant="secondary" onClick={() => setArchiving(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void send(`/api/opportunity-bank/${archiving.id}`, "PATCH", { archived: true }).then(done => { if (done) setArchiving(null); })}>{busy ? "Saving…" : "Archive"}</Button></>}>
          <div className="fxp-stack">
            <Alert tone="warning">{BANK_ARCHIVE_WARNING}</Alert>
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </Modal>
      )}
      {editing && (
        <Modal open size="lg" onClose={() => setEditing(null)} title={editing.id ? "Edit opportunity" : "Add opportunity"}
          footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button></>}>
          <div className="fxp-stack">
            <FormField label="Country" required><Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={editing.draft.country} onChange={country => set({ country })} /></FormField>
            <FormField label="League or tier" required help={`For example "NPL" or "1st Division (2nd tier)". Up to ${BANK_CAPS.league} characters.`}>
              <Input name="league" maxLength={BANK_CAPS.league} value={editing.draft.league} onChange={event => set({ league: event.target.value })} />
            </FormField>
            {looksLikeClub(editing.draft.league) && <Alert tone="warning">{CLUB_NAME_WARNING}</Alert>}
            <CheckboxGroup label="Positions (none ticked: Any position)" name="positions" options={POSITION_OPTIONS} value={editing.draft.positions}
              onChange={(value, checked) => set({ positions: checked ? [...editing.draft.positions, value] : editing.draft.positions.filter(item => item !== value) })} />
            <FormField label="Passport rule" required help={`As the club put it, for example "Visa spot". Up to ${BANK_CAPS.passportRule} characters.`}>
              <Input name="passportRule" maxLength={BANK_CAPS.passportRule} value={editing.draft.passportRule} onChange={event => set({ passportRule: event.target.value })} />
            </FormField>
            <FormField label="Passport group" required><Dropdown name="passportGroup" options={BANK_PASSPORT_GROUPS} value={editing.draft.passportGroup} onChange={passportGroup => set({ passportGroup })} /></FormField>
            <FormField label="Pay" required help={`For example "AUD 800-1000/match". Up to ${BANK_CAPS.pay} characters.`}>
              <Input name="pay" maxLength={BANK_CAPS.pay} value={editing.draft.pay} onChange={event => set({ pay: event.target.value })} />
            </FormField>
            <FormField label="Perks" markOptional help={`Up to ${BANK_CAPS.perks} characters.`}>
              <Input name="perks" maxLength={BANK_CAPS.perks} value={editing.draft.perks} onChange={event => set({ perks: event.target.value })} />
            </FormField>
            <FormField label="Requirements" markOptional help={`Up to ${BANK_CAPS.requirements} characters.`}>
              <Textarea name="requirements" rows={3} maxLength={BANK_CAPS.requirements} value={editing.draft.requirements} onChange={event => set({ requirements: event.target.value })} />
            </FormField>
            <FormField label="Timing or signing" markOptional help={`For example "Direct signing" or "Travel Dec/Jan". Up to ${BANK_CAPS.timing} characters.`}>
              <Input name="timing" maxLength={BANK_CAPS.timing} value={editing.draft.timing} onChange={event => set({ timing: event.target.value })} />
            </FormField>
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
