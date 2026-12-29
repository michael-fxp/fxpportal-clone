"use client";
import { useEffect, useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, FormField, Item, ItemGroup, Modal, PanelTabs, RecordDataTable, StatusBadge, Textarea } from "@fxp/design-system";
import { MINIMUM_LEVEL_LABEL, OPPORTUNITY_KINDS, PASSPORT_REQUIREMENTS, ageChip, blankOpportunityDraft, opportunityBody } from "@/lib/opportunities";
import type { LiveOpportunity, OpportunityDraft } from "@/lib/opportunities";
import { opportunityTab, readQueueFilters } from "@/lib/opportunity-request-queue";
import type { RequestQueuePage } from "@/server/opportunity-request-queue";
import type { OpportunityWork } from "@/server/opportunity-work";
import { countryName } from "@/lib/payment-plan";
import { positionName } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { PARTNER_DECLINE_MAX, PARTNER_STATUS_TONE, STAFF_STATUS_LABEL, submissionFacts } from "@/lib/partner-opportunities";
import type { StaffPartnerSubmission } from "@/lib/partner-opportunities";
import { useAddress } from "@/lib/use-address";
import { OpportunityFormModal } from "./opportunity-form";
import { RequestPreviewModal } from "./opportunity-request-preview";
import { PlayerRequestsPanel } from "./player-requests-panel";

export { salaryHelp } from "./opportunity-form";
type Draft = OpportunityDraft;
const blank = blankOpportunityDraft;
const draftOf = (row: LiveOpportunity): Draft => ({
  country: row.country, levelTier: row.levelTier, positions: row.positions, kind: row.kind, opportunityOn: row.opportunityOn, passport: row.passport,
  division: row.division ?? "", ageMin: row.ageMin === null ? "" : String(row.ageMin), ageMax: row.ageMax === null ? "" : String(row.ageMax), timing: row.timing ?? "",
  salary: row.salary ?? "", perks: row.perks ?? "", requirements: row.requirements ?? "",
});
/** Issue #268: Publish opens the log's own form prefilled from a partner's submission (dated today); the team and the offer are never copied. */
export const draftFromPartner = (row: StaffPartnerSubmission, today: string): Draft => ({
  ...blank(), country: row.country, levelTier: row.levelTier, positions: row.positions, kind: row.kind, passport: row.passport, opportunityOn: today,
});
const bodyOf = opportunityBody;
const label = (options: readonly { value: string; label: string }[], value: string) => options.find(option => option.value === value)?.label ?? value;

/**
 * Opportunities (`/opportunities`), admins and Recruitment staff, in three tabs (issue #862): the Opportunities log, Player requests and From partners. The tab, the request filters
 * and the open request live in the address, so a link from the bell or the Dashboard opens its place, also while the page is open.
 * The log (issue #179) is the source of the "Recent opportunities" an unpaid player sees. Create, edit and archive; no delete. No club name: the form has no field for one.
 * Issue #489: an optional salary, shown only on a live player's card and locked once the row has a request. Issue #231: open or close a row (only open rows reach live players).
 */
export function OpportunitiesPage({ initial, counts, work, queue, fromPartners = [] }: {
  initial: LiveOpportunity[]; /** The requests per opportunity. */ counts: Record<string, number>; /** What waits on the two action tabs; null when it could not be read. */ work: OpportunityWork | null;
  /** The first page of Player requests, when the address opens that tab. */ queue: RequestQueuePage | null; fromPartners?: StaffPartnerSubmission[];
}) {
  const router = useRouter(), [address, setAddress] = useAddress(), tab = opportunityTab(address), requestId = address.get("request") ?? "";
  const [version, setVersion] = useState(0);
  const changed = () => { setVersion(value => value + 1); router.refresh(); };
  // A partner notice sent before the tabs links to `#from-partners`.
  useEffect(() => { if (window.location.hash === "#from-partners") setAddress({ tab: "partners", request: "" }); });
  /** `partner`: the submission being published (issue #268); saving then publishes it instead of adding a row. */
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft; partner?: StaffPartnerSubmission } | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [pageSize, setPageSize] = useState(50), [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(initial.length / pageSize)), rows = initial.slice((page - 1) * pageSize, page * pageSize), openRows = initial.filter(row => row.status === "open" && !row.archived).length;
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
    if (editing.partner) {
      if (await send(`/api/partner-opportunities/${editing.partner.id}`, "PATCH", { action: "publish", opportunity: bodyOf(editing.draft) })) setEditing(null);
      return;
    }
    if (await send(editing.id ? `/api/opportunities/${editing.id}` : "/api/opportunities", editing.id ? "PATCH" : "POST", bodyOf(editing.draft))) setEditing(null);
  }
  const set = (patch: Partial<Draft>) => setEditing(current => current && { ...current, draft: { ...current.draft, ...patch } });
  const log = (
    <div className="fxp-stack">
      <p className="muted">Unpaid players see up to 3 opportunities from the last 60 days that match their position and passport and whose minimum level they reach. Live players see the open ones and can request those that fit them. Never enter a club name. A salary shows only to live players and is locked once a player requests the role.</p>
      <RecordDataTable label="Opportunities log" rows={rows} rowKey={row => row.id} recordNoun={["opportunity", "opportunities"]}
        onAdd={() => { setError(""); setEditing({ id: null, draft: blank() }); }} addLabel="Add opportunity"
        pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} page={page} pages={pages} total={initial.length} onPageChange={setPage}
        emptyMessage="No opportunities yet." stackOnMobile
        columns={[
          { key: "date", header: "Date", render: row => row.opportunityOn },
          { key: "country", header: "Country", render: row => countryName(row.country) },
          { key: "level", header: MINIMUM_LEVEL_LABEL, render: row => row.levelTier },
          { key: "division", header: "Division", render: row => row.division ?? "" },
          { key: "position", header: "Positions", render: row => row.positions.map(positionName).join(", ") },
          { key: "kind", header: "Trial or signing", render: row => label(OPPORTUNITY_KINDS, row.kind) },
          { key: "passport", header: "Passport", render: row => label(PASSPORT_REQUIREMENTS, row.passport) },
          { key: "age", header: "Age", render: row => ageChip(row.ageMin, row.ageMax)?.replace(/^Age /, "") ?? "" },
          { key: "timing", header: "Timing", render: row => row.timing ?? "" },
          { key: "salary", header: "Salary", render: row => row.salary ?? "" },
          { key: "status", header: "Status", render: row => row.archived ? <StatusBadge>Archived</StatusBadge> : row.status === "open" ? <StatusBadge tone="success">Open</StatusBadge> : <StatusBadge>Closed</StatusBadge> },
          { key: "requests", header: "Requests", render: row => String(counts[row.id] ?? 0) },
        ]}
        rowActions={row => <>
          <Button variant="secondary" size="small" disabled={busy} onClick={() => { setError(""); setEditing({ id: row.id, draft: draftOf(row) }); }}>Edit</Button>
          {!row.archived && <Button variant="secondary" size="small" disabled={busy} onClick={() => void send(`/api/opportunities/${row.id}`, "PATCH", { status: row.status === "open" ? "closed" : "open" })}>{row.status === "open" ? "Close" : "Open"}</Button>}
          <Button variant="clear" size="small" disabled={busy} onClick={() => void send(`/api/opportunities/${row.id}`, "PATCH", { archived: !row.archived })}>{row.archived ? "Restore" : "Archive"}</Button>
        </>} />
      {error && !editing && <Alert tone="error">{error}</Alert>}
    </div>
  );
  return (
    <div className="admin-grid">
      <h1>Opportunities</h1>
      <PanelTabs label="Opportunities sections" id="opportunities" lazy active={tab} onChange={value => setAddress({ tab: value === "log" ? "" : value, request: "" })} panels={[
        { value: "log", label: "Opportunities log", count: openRows, countLabel: `${openRows} open`, content: log },
        { value: "requests", label: "Player requests", count: work?.requests, countLabel: work ? `${work.requests} unanswered` : undefined,
          content: <PlayerRequestsPanel initial={queue} filters={readQueueFilters(address)} version={version} onAddress={setAddress} onOpen={id => setAddress({ tab: "requests", request: id })} onChanged={changed} /> },
        { value: "partners", label: "From partners", count: work?.partners, countLabel: work ? `${work.partners} to decide` : undefined,
          content: <FromPartnersCard rows={fromPartners} busy={busy} onPublish={row => { setError(""); setEditing({ id: null, draft: draftFromPartner(row, new Date().toISOString().slice(0, 10)), partner: row }); }}
            onDecline={async (row, reason) => send(`/api/partner-opportunities/${row.id}`, "PATCH", { action: "decline", reason })} error={editing ? "" : error} /> },
      ]} />
      {tab === "requests" && requestId && <RequestPreviewModal key={requestId} requestId={requestId} onClose={() => setAddress({ tab: "requests", request: "" })} onChanged={changed} />}
      {editing && (
        <OpportunityFormModal title={editing.partner ? `Publish: from ${editing.partner.partnerName}` : editing.id ? "Edit opportunity" : "Add opportunity"}
          draft={editing.draft} onChange={set} onCancel={() => setEditing(null)} onSave={() => void save()} busy={busy} error={error}
          saveLabel={editing.partner ? "Publish" : "Save"} requests={editing.id ? counts[editing.id] ?? 0 : 0}
          intro={editing.partner && <p className="muted">Publishing adds this row to the log as open, and alerts the live players it fits. The team ({editing.partner.team}) and the offer stay with the submission: never enter them here.</p>} />
      )}
    </div>
  );
}

/**
 * Issue #268, slice C: opportunities placement partners sent, tagged "Partner: <name>". New ones first. Publish opens the log's form prefilled; Decline asks for the
 * reason the partner sees. Each notice sits under its buttons.
 */
function FromPartnersCard({ rows, busy, onPublish, onDecline, error }: {
  rows: StaffPartnerSubmission[]; busy: boolean; error: string; onPublish: (row: StaffPartnerSubmission) => void; onDecline: (row: StaffPartnerSubmission, reason: string) => Promise<boolean>;
}) {
  const [declining, setDeclining] = useState<{ row: StaffPartnerSubmission; reason: string } | null>(null), [problem, setProblem] = useState("");
  async function confirmDecline() {
    if (!declining) return;
    if (!declining.reason.trim()) { setProblem("Enter the reason the partner will see."); return; }
    if (await onDecline(declining.row, declining.reason.trim())) setDeclining(null);
  }
  return (
    <Card>
      <h2 className="section-title">From partners</h2>
      <p className="muted">Opportunities placement partners sent. Publish adds one to the log as open and alerts the players it fits; the team and the offer never reach a player. Decline tells the partner why.</p>
      {rows.length === 0 ? <p className="muted">No opportunities from partners yet.</p> : (
        <ItemGroup aria-label="From partners">
          {rows.map(row => (
            <Item key={row.id} variant="outline" icon="megaphone"
              title={<>{row.team}{" "}<StatusBadge tone="info">{`Partner: ${row.partnerName}`}</StatusBadge>{" "}<StatusBadge tone={PARTNER_STATUS_TONE[row.status]}>{STAFF_STATUS_LABEL[row.status]}</StatusBadge></>}
              description={<>
                {submissionFacts(row)} · {row.createdAt.slice(0, 10)}
                {row.offer && <><br />Offer: {row.offer}</>}
                {row.notes && <><br />Notes: {row.notes}</>}
                {row.status === "declined" && row.declineReason && <><br />Declined: {row.declineReason}</>}
              </>}
              actions={row.status === "submitted" ? <>
                <Button size="small" icon="check" disabled={busy} onClick={() => onPublish(row)}>Publish</Button>
                <Button variant="clear" size="small" disabled={busy} onClick={() => { setProblem(""); setDeclining({ row, reason: "" }); }}>Decline</Button>
              </> : undefined} />
          ))}
        </ItemGroup>
      )}
      {error && !declining && <Alert tone="error">{error}</Alert>}
      {declining && (
        <Modal open onClose={() => setDeclining(null)} title={`Decline: from ${declining.row.partnerName}`}
          footer={<><Button variant="secondary" onClick={() => setDeclining(null)}>Cancel</Button><Button variant="destructive" disabled={busy} onClick={() => void confirmDecline()}>{busy ? "Saving…" : "Decline"}</Button></>}>
          <div className="fxp-stack">
            <p className="muted">{declining.row.team} · {submissionFacts(declining.row)}</p>
            <FormField label="Reason" required help={`The partner sees this. Up to ${PARTNER_DECLINE_MAX} characters.`}>
              <Textarea name="reason" rows={3} maxLength={PARTNER_DECLINE_MAX} value={declining.reason} onChange={event => { setProblem(""); setDeclining({ ...declining, reason: event.target.value }); }} />
            </FormField>
            {(problem || error) && <Alert tone="error">{problem || error}</Alert>}
          </div>
        </Modal>
      )}
    </Card>
  );
}
