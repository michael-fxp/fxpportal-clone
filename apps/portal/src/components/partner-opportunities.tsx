"use client";
import { useMemo, useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, ChipToggleGroup, Dropdown, FormField, Input, Modal, ModalFooter, RecordDataTable, SearchField, StatusBadge, Textarea, ToneChip } from "@fxp/design-system";
import { localTableRows } from "@/hooks/use-local-table";
import { LEVEL_OPTIONS } from "@/lib/registration";
import { KIND_LABEL, OPPORTUNITY_KINDS, OPPORTUNITY_POSITIONS_MAX, PASSPORT_CHIP, PASSPORT_REQUIREMENTS } from "@/lib/opportunities";
import {
  PARTNER_NOTES_MAX, PARTNER_OFFER_MAX, PARTNER_OPPORTUNITY_COPY as COPY, PARTNER_PASSPORT_TONE, PARTNER_STATUS_LABEL, PARTNER_STATUS_TONE, PARTNER_TEAM_MAX,
  submissionPositions, submissionSearchText,
} from "@/lib/partner-opportunities";
import type { PartnerSubmission } from "@/lib/partner-opportunities";
import { COUNTRIES, countryName } from "@/lib/payment-plan";
import { POSITION_NAMES } from "@/lib/field-lists";
import { failureMessage } from "@/lib/http";
import { PartnerFrame } from "./partner-home";

type Draft = { country: string; team: string; positions: string[]; passport: string; kind: string; levelTier: string; offer: string; notes: string };
const blank = (countries: readonly string[]): Draft => ({ country: countries.length === 1 ? countries[0]! : "", team: "", positions: [], passport: "any", kind: "trial", levelTier: "", offer: "", notes: "" });
/** Issue #473: "ST · Striker" chips, in the Opportunities log's position order. */
const POSITION_CHIPS = Object.entries(POSITION_NAMES).map(([value, name]) => ({ value, label: `${value} · ${name}` }));

/**
 * Issue #268, slice C: the partner's opportunity form and the status of their own submissions. `countries` is the partner's countries: when set, the country list is
 * only those; when empty, any country (owner decision 4). The server checks the same rule.
 * Issue #473: a search and New opportunity above one paged table (10 rows a page) with the decline reason under a declined row; the form is a modal. After a send the
 * modal closes and the notice shows under the New opportunity button.
 */
export function PartnerOpportunities({ countries, submissions }: { countries: string[]; submissions: PartnerSubmission[] }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false), [draft, setDraft] = useState<Draft>(() => blank(countries)), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [sent, setSent] = useState(false);
  const options = countries.length ? COUNTRIES.filter(option => countries.includes(option.value)) : COUNTRIES;
  const set = (patch: Partial<Draft>) => { setDraft(current => ({ ...current, ...patch })); setError(""); };
  async function send() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/partner/opportunities", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...draft, offer: draft.offer.trim() || null, notes: draft.notes.trim() || null }) });
      if (!response.ok) { setError(await failureMessage(response, "The opportunity could not be sent. Try again.")); return; }
      setDraft(blank(countries)); setOpen(false); setSent(true); router.refresh();
    } catch { setError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <PartnerFrame>
      <div className="partner-toolbar">
        <SearchField className="partner-toolbar__search" variant="outline" label={COPY.search} placeholder={COPY.search} shortcut={null} value={search} onChange={setSearch} />
        <Button type="button" icon="plus" onClick={() => { setError(""); setSent(false); setOpen(true); }}>{COPY.formTitle}</Button>
      </div>
      {sent && <Alert tone="success">{COPY.sent}</Alert>}
      <PartnerSubmissionList submissions={submissions} search={search} />
      {open && (
        <Modal open size="lg" title={COPY.formTitle} description={COPY.intro} onClose={() => { if (!busy) setOpen(false); }}>
          <form className="fxp-stack partner-opportunity-form" onSubmit={event => { event.preventDefault(); void send(); }}>
            <div className="partner-form-row partner-form-row--2">
              <FormField label={COPY.country} required help={countries.length ? COPY.countryHelpLimited : undefined}>
                <Dropdown name="country" options={options} placeholder={COPY.countryAny} value={draft.country} onChange={country => set({ country })} />
              </FormField>
              <FormField label={COPY.team} required help={COPY.teamHelp} labelAside={<ToneChip tone="neutral">{COPY.staffOnly}</ToneChip>}>
                <Input name="team" maxLength={PARTNER_TEAM_MAX} value={draft.team} onChange={event => set({ team: event.target.value })} />
              </FormField>
            </div>
            <div className="partner-positions">
              <div className="partner-positions__head">
                <span className="field-label" id="partner-positions-label">{COPY.positions}</span>
                <span className="partner-positions__count fxp-figure" aria-live="polite">{COPY.positionsPicked(draft.positions.length)}</span>
              </div>
              <ChipToggleGroup label={COPY.positions} options={POSITION_CHIPS} value={draft.positions} max={OPPORTUNITY_POSITIONS_MAX} layout="grid" onChange={positions => set({ positions })} />
            </div>
            <div className="partner-form-row partner-form-row--3">
              <FormField label={COPY.passport} required><Dropdown name="passport" options={PASSPORT_REQUIREMENTS} value={draft.passport} onChange={passport => set({ passport })} /></FormField>
              <FormField label={COPY.kind} required><Dropdown name="kind" options={OPPORTUNITY_KINDS} value={draft.kind} onChange={kind => set({ kind })} /></FormField>
              <FormField label={COPY.levelTier} help={COPY.levelTierHelp} required><Dropdown name="levelTier" options={LEVEL_OPTIONS} placeholder="Choose a level" value={draft.levelTier} onChange={levelTier => set({ levelTier })} /></FormField>
            </div>
            <FormField label={COPY.offer} markOptional help={COPY.offerHelp}><Input name="offer" maxLength={PARTNER_OFFER_MAX} value={draft.offer} onChange={event => set({ offer: event.target.value })} /></FormField>
            <FormField label={COPY.notes} markOptional help={COPY.notesHelp}><Textarea name="notes" rows={4} maxLength={PARTNER_NOTES_MAX} value={draft.notes} onChange={event => set({ notes: event.target.value })} /></FormField>
            {error && <Alert tone="error">{error}</Alert>}
            <ModalFooter className="modal__footer--split">
              <span className="modal__spacer" />
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{COPY.cancel}</Button>
              <Button type="submit" icon="paper-plane" disabled={busy}>{busy ? COPY.sending : COPY.send}</Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
    </PartnerFrame>
  );
}

/**
 * The partner's own submissions with their status, and the reason of a declined one on a line under its row. No staff name and no log id. Issue #473: a paged table
 * (10 rows a page) filtered by `search` (team, country, positions, type, tier, passport, status, reason); a new search goes back to page 1.
 */
export function PartnerSubmissionList({ submissions, search = "" }: { submissions: PartnerSubmission[]; search?: string }) {
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(10), [searched, setSearched] = useState(search);
  if (searched !== search) { setSearched(search); setPage(1); }
  const matched = useMemo(() => localTableRows(submissions, { text: submissionSearchText, search }), [submissions, search]);
  const pages = Math.max(1, Math.ceil(matched.length / pageSize)), current = Math.min(page, pages);
  return (
    <RecordDataTable label={COPY.tableLabel} rows={matched.slice((current - 1) * pageSize, current * pageSize)} rowKey={row => row.id} recordNoun={["opportunity", "opportunities"]} stackOnMobile paginationVariant="compact"
      page={current} pages={pages} total={matched.length} onPageChange={setPage} pageSize={pageSize} pageSizeOptions={[10, 20, 50]} onPageSizeChange={size => { setPageSize(size); setPage(1); }}
      emptyMessage={submissions.length ? COPY.noMatch : COPY.none}
      renderSubRow={row => row.status === "declined" && row.declineReason ? `${COPY.reason}: ${row.declineReason}` : null}
      columns={[
        { key: "team", header: COPY.columns.team, className: "partner-cell--strong", render: row => row.team },
        { key: "country", header: COPY.columns.country, render: row => countryName(row.country) },
        { key: "positions", header: COPY.columns.positions, className: "partner-cell--wrap", render: row => submissionPositions(row.positions) },
        { key: "typeTier", header: COPY.columns.typeTier, render: row => <span className="partner-stack"><span>{KIND_LABEL[row.kind]}</span><small>{row.levelTier}</small></span> },
        { key: "passport", header: COPY.columns.passport, render: row => <ToneChip tone={PARTNER_PASSPORT_TONE[row.passport]}>{PASSPORT_CHIP[row.passport]}</ToneChip> },
        { key: "submitted", header: COPY.columns.submitted, className: "fxp-figure", render: row => row.createdAt.slice(0, 10) },
        { key: "status", header: COPY.columns.status, className: "partner-cell--end", render: row => <StatusBadge tone={PARTNER_STATUS_TONE[row.status]}>{PARTNER_STATUS_LABEL[row.status]}</StatusBadge> },
      ]} />
  );
}
