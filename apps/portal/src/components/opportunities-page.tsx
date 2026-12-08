"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, CheckboxGroup, DatePicker, Dropdown, FormField, Input, Item, ItemGroup, Modal, RecordDataTable, StatusBadge, Textarea } from "@fxp/design-system";
import { LEVEL_OPTIONS } from "@/lib/registration";
import { OPPORTUNITY_KINDS, OPPORTUNITY_POSITIONS_MAX, OPPORTUNITY_SALARY_MAX, OPPORTUNITY_TEXT_MAX, PASSPORT_REQUIREMENTS, SALARY_HELP, ageChip, looksLikeClub } from "@/lib/opportunities";
import type { AdminRequestStatus, LiveOpportunity } from "@/lib/opportunities";
import type { AdminRequest, RequestQueue } from "@/server/opportunity-requests";
import { COUNTRIES, countryName } from "@/lib/payment-plan";
import { POSITION_OPTIONS, positionName } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { PARTNER_DECLINE_MAX, PARTNER_STATUS_TONE, STAFF_STATUS_LABEL, submissionFacts } from "@/lib/partner-opportunities";
import type { StaffPartnerSubmission } from "@/lib/partner-opportunities";

type Draft = { country: string; levelTier: string; positions: string[]; kind: string; opportunityOn: string; passport: string; division: string; ageMin: string; ageMax: string; timing: string; salary: string };
const blank = (): Draft => ({ country: "", levelTier: "", positions: [], kind: "trial", opportunityOn: "", passport: "any", division: "", ageMin: "", ageMax: "", timing: "", salary: "" });
const draftOf = (row: LiveOpportunity): Draft => ({
  country: row.country, levelTier: row.levelTier, positions: row.positions, kind: row.kind, opportunityOn: row.opportunityOn, passport: row.passport,
  division: row.division ?? "", ageMin: row.ageMin === null ? "" : String(row.ageMin), ageMax: row.ageMax === null ? "" : String(row.ageMax), timing: row.timing ?? "",
  salary: row.salary ?? "",
});
/** Issue #268: Publish opens the log's own form prefilled from a partner's submission (dated today); the team and the offer are never copied. */
export const draftFromPartner = (row: StaffPartnerSubmission, today: string): Draft => ({
  ...blank(), country: row.country, levelTier: row.levelTier, positions: row.positions, kind: row.kind, passport: row.passport, opportunityOn: today,
});
const bodyOf = (draft: Draft) => ({ ...draft, ageMin: draft.ageMin.trim() || null, ageMax: draft.ageMax.trim() || null, division: draft.division.trim() || null, timing: draft.timing.trim() || null, salary: draft.salary.trim() || null });
const SET_LABEL: Record<AdminRequestStatus, string> = { sent_to_club: "Send to club", not_a_fit: "Not a fit", closed: "Close" };
/** Issue #267: what an admin can set on a request, with "Club responded" (a request Sent to club with no response yet: starts the player's 24 hours). */
export type RequestAction = AdminRequestStatus | "club_responded";
export const ACTION_DONE: Record<RequestAction, string> = {
  sent_to_club: "Marked Sent to club. The player was notified.", not_a_fit: "Marked Not a fit. The player was notified.", closed: "Marked Closed. The player was notified.",
  club_responded: "Marked Club responded. The player has 24 hours to answer and was notified.",
};
/** Issue #489: the Salary field's help; with requests on the row it says the salary is locked, and over the limit it says so (the API refuses 41). */
export const salaryHelp = (salary: string, requests: number) =>
  salary.trim().length > OPPORTUNITY_SALARY_MAX ? `Keep the salary to ${OPPORTUNITY_SALARY_MAX} characters.`
    : requests > 0 ? `Locked: ${requests === 1 ? "a player has" : `${requests} players have`} requested this role, so the salary cannot be changed. For example "€1,500–2,000 / month".`
      : `${SALARY_HELP} For example "€1,500–2,000 / month". Up to ${OPPORTUNITY_SALARY_MAX} characters.`;
const label = (options: readonly { value: string; label: string }[], value: string) => options.find(option => option.value === value)?.label ?? value;

/** Issue #231: the status actions of one request; the current status has none. Each notice sits under its buttons. Issue #267: "Club responded" on Sent to club. */
export function RequestActions({ request, busy, onSet }: { request: AdminRequest; busy: boolean; onSet: (request: AdminRequest, action: RequestAction) => void }) {
  return <>
    {request.stage === "sent_to_club" && <Button variant="secondary" size="small" icon="check" disabled={busy} onClick={() => onSet(request, "club_responded")}>Club responded</Button>}
    {(Object.keys(SET_LABEL) as AdminRequestStatus[]).filter(status => status !== request.status)
      .map(status => <Button key={status} variant={status === "sent_to_club" ? "secondary" : "clear"} size="small" disabled={busy} onClick={() => onSet(request, status)}>{SET_LABEL[status]}</Button>)}
  </>;
}
/** The badge tone of a request's combined status (issue #267): waiting on someone is a warning, No response is danger, a yes or Sent to club is success. */
export const requestTone = (stage: AdminRequest["stage"]) =>
  stage === "requested" || stage === "club_responded" ? "warning" : stage === "no_response" ? "danger" : stage === "sent_to_club" || stage === "interested" ? "success" : undefined;
/** "Club responded · answer by 26 Nov, 10:00 UTC": the badge's text with the deadline while it is open (UTC, so the server and the browser render the same text). */
export const requestBadgeText = (request: AdminRequest) =>
  request.stage === "club_responded" && request.deadlineAt ? `${request.stageLabel} · answer by ${new Date(request.deadlineAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC` : request.stageLabel;

/**
 * The Opportunities log (issue #179), admins only: the source of the "Recent opportunities" an unpaid player sees. Create, edit and archive; no delete.
 * No club name: the form has no field for one. Issue #489: an optional salary, shown only on a live player's card and locked once the row has a request.
 * Issue #231: open or close a row (only open rows reach live players), the optional division, age range and timing, more than one position, a request count per row and
 * the request queue (Send to club, Not a fit, Close; each change notifies the player).
 */
export function OpportunitiesPage({ initial, queue, fromPartners = [] }: { initial: LiveOpportunity[]; queue: RequestQueue; fromPartners?: StaffPartnerSubmission[] }) {
  const router = useRouter();
  /** `partner`: the submission being published (issue #268); saving then publishes it instead of adding a row. */
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft; partner?: StaffPartnerSubmission } | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [pageSize, setPageSize] = useState(50), [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(initial.length / pageSize)), rows = initial.slice((page - 1) * pageSize, page * pageSize);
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
  return (
    <div className="admin-grid">
      <h1>Opportunities log</h1>
      <p className="muted">Unpaid players see up to 3 opportunities from the last 60 days that match their position, level tier and passport. Live players see the open ones and can request those that fit them. Never enter a club name. A salary shows only to live players and is locked once a player requests the role.</p>
      <RecordDataTable label="Opportunities log" rows={rows} rowKey={row => row.id} recordNoun={["opportunity", "opportunities"]}
        onAdd={() => { setError(""); setEditing({ id: null, draft: blank() }); }} addLabel="Add opportunity"
        pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} page={page} pages={pages} total={initial.length} onPageChange={setPage}
        emptyMessage="No opportunities yet." stackOnMobile
        columns={[
          { key: "date", header: "Date", render: row => row.opportunityOn },
          { key: "country", header: "Country", render: row => countryName(row.country) },
          { key: "level", header: "Level tier", render: row => row.levelTier },
          { key: "division", header: "Division", render: row => row.division ?? "" },
          { key: "position", header: "Positions", render: row => row.positions.map(positionName).join(", ") },
          { key: "kind", header: "Trial or signing", render: row => label(OPPORTUNITY_KINDS, row.kind) },
          { key: "passport", header: "Passport", render: row => label(PASSPORT_REQUIREMENTS, row.passport) },
          { key: "age", header: "Age", render: row => ageChip(row.ageMin, row.ageMax)?.replace(/^Age /, "") ?? "" },
          { key: "timing", header: "Timing", render: row => row.timing ?? "" },
          { key: "salary", header: "Salary", render: row => row.salary ?? "" },
          { key: "status", header: "Status", render: row => row.archived ? <StatusBadge>Archived</StatusBadge> : row.status === "open" ? <StatusBadge tone="success">Open</StatusBadge> : <StatusBadge>Closed</StatusBadge> },
          { key: "requests", header: "Requests", render: row => String(queue.counts[row.id] ?? 0) },
        ]}
        rowActions={row => <>
          <Button variant="secondary" size="small" disabled={busy} onClick={() => { setError(""); setEditing({ id: row.id, draft: draftOf(row) }); }}>Edit</Button>
          {!row.archived && <Button variant="secondary" size="small" disabled={busy} onClick={() => void send(`/api/opportunities/${row.id}`, "PATCH", { status: row.status === "open" ? "closed" : "open" })}>{row.status === "open" ? "Close" : "Open"}</Button>}
          <Button variant="clear" size="small" disabled={busy} onClick={() => void send(`/api/opportunities/${row.id}`, "PATCH", { archived: !row.archived })}>{row.archived ? "Restore" : "Archive"}</Button>
        </>} />
      {error && !editing && <Alert tone="error">{error}</Alert>}
      <FromPartnersCard rows={fromPartners} busy={busy} onPublish={row => { setError(""); setEditing({ id: null, draft: draftFromPartner(row, new Date().toISOString().slice(0, 10)), partner: row }); }}
        onDecline={async (row, reason) => send(`/api/partner-opportunities/${row.id}`, "PATCH", { action: "decline", reason })} error={editing ? "" : error} />
      <RequestQueueCard requests={queue.requests} busy={busy} onSet={(request, status) => void send(`/api/opportunity-requests/${request.id}`, "PATCH", { status })} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing.partner ? `Publish: from ${editing.partner.partnerName}` : editing.id ? "Edit opportunity" : "Add opportunity"}
          footerAlign="end" footer={<>
            <div className="fxp-row"><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : editing.partner ? "Publish" : "Save"}</Button></div>
            {/* Issue #489: a refusal (for example the salary lock's 409) sits under the Save button. */}
            {error && <Alert tone="error">{error}</Alert>}
          </>}>
          <div className="fxp-stack">
            {editing.partner && <p className="muted">Publishing adds this row to the log as open, and alerts the live players it fits. The team ({editing.partner.team}) and the offer stay with the submission: never enter them here.</p>}
            <FormField label="Country" required><Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={editing.draft.country} onChange={country => set({ country })} /></FormField>
            <FormField label="Level tier" required><Dropdown name="levelTier" options={LEVEL_OPTIONS} placeholder="Choose a tier" value={editing.draft.levelTier} onChange={levelTier => set({ levelTier })} /></FormField>
            <CheckboxGroup label={`Positions (up to ${OPPORTUNITY_POSITIONS_MAX})`} name="positions" required options={POSITION_OPTIONS} value={editing.draft.positions}
              disabledValues={editing.draft.positions.length >= OPPORTUNITY_POSITIONS_MAX ? POSITION_OPTIONS.map(option => option.value).filter(value => !editing.draft.positions.includes(value)) : []}
              onChange={(value, checked) => set({ positions: checked ? [...editing.draft.positions, value] : editing.draft.positions.filter(item => item !== value) })} />
            <FormField label="League or division" markOptional help={looksLikeClub(editing.draft.division) ? "This looks like a club name. Enter the league or division only." : `For example "Division 2" or "III Liga". Never a club name. Up to ${OPPORTUNITY_TEXT_MAX} characters.`}>
              <Input name="division" maxLength={OPPORTUNITY_TEXT_MAX} value={editing.draft.division} onChange={event => set({ division: event.target.value })} />
            </FormField>
            <FormField label="Trial or signing" required><Dropdown name="kind" options={OPPORTUNITY_KINDS} value={editing.draft.kind} onChange={kind => set({ kind })} /></FormField>
            <FormField label="Opportunity date" required><DatePicker name="opportunityOn" value={editing.draft.opportunityOn} onChange={opportunityOn => set({ opportunityOn })} /></FormField>
            <FormField label="Passport requirement" required><Dropdown name="passport" options={PASSPORT_REQUIREMENTS} value={editing.draft.passport} onChange={passport => set({ passport })} /></FormField>
            <FormField label="Minimum age" markOptional><Input name="ageMin" type="number" inputMode="numeric" min={10} max={60} value={editing.draft.ageMin} onChange={event => set({ ageMin: event.target.value })} /></FormField>
            <FormField label="Maximum age" markOptional><Input name="ageMax" type="number" inputMode="numeric" min={10} max={60} value={editing.draft.ageMax} onChange={event => set({ ageMax: event.target.value })} /></FormField>
            <FormField label="Timing" markOptional help={`For example "Arrive early Jan". Up to ${OPPORTUNITY_TEXT_MAX} characters.`}>
              <Input name="timing" maxLength={OPPORTUNITY_TEXT_MAX} value={editing.draft.timing} onChange={event => set({ timing: event.target.value })} />
            </FormField>
            <FormField label="Salary" markOptional help={salaryHelp(editing.draft.salary, editing.id ? queue.counts[editing.id] ?? 0 : 0)}>
              <Input name="salary" maxLength={OPPORTUNITY_SALARY_MAX} value={editing.draft.salary} onChange={event => set({ salary: event.target.value })} />
            </FormField>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Issue #231: the request queue: requests waiting first (oldest first), then the rest. Each row links to the player's record. */
function RequestQueueCard({ requests, busy, onSet }: { requests: AdminRequest[]; busy: boolean; onSet: (request: AdminRequest, status: RequestAction) => void }) {
  return (
    <Card>
      <h2 className="section-title">Requests</h2>
      <p className="muted">Live players request open opportunities that fit them. Each status change notifies the player. {`At 3 "Not a fit" since the last unpause, the player's requests pause.`} {"When a club responds, mark Club responded: the player has 24 hours to answer. With no answer it shows No response and you can close it."}</p>
      {requests.length === 0 ? <p className="muted">No requests yet.</p> : (
        <ul className="fxp-stack" aria-label="Requests">
          {requests.map(request => (
            <li key={request.id} className="fxp-row">
              <span>
                <strong>{request.contactId ? <a href={`/players/${encodeURIComponent(request.contactId)}`}>{request.playerName}</a> : request.playerName}</strong>
                {" · "}{request.title}{" · "}{request.detail}{" · "}{request.createdAt.slice(0, 10)}
              </span>
              <span className="fxp-row">
                <StatusBadge tone={requestTone(request.stage)}>{requestBadgeText(request)}</StatusBadge>
                <RequestActions request={request} busy={busy} onSet={onSet} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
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
    <div id="from-partners"><Card>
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
    </Card></div>
  );
}
