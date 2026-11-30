"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, ConfirmModal, FormField, Input, CountryPicker, Modal, ModalFooter, RecordDataTable, StatusBadge } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { COUNTRIES, countryName } from "@/lib/payment-plan";
import { PARTNER_COUNTRIES_MAX, PARTNER_LOGIN_NAME_MAX, PARTNER_NAME_MAX } from "@/lib/partners";
import type { Partner, PartnerImportReport, PartnerImportState, PartnerLogin } from "@/lib/partners";

type Editing = { partner: Partner | null; name: string };
type Inviting = { partner: Partner; name: string; email: string };
type Countries = { partner: Partner; countries: string[] };

/** Issue #268: the login cell. No login, or its status. */
export function LoginStatus({ login }: { login: PartnerLogin | null }) {
  if (!login) return <span className="muted">No login</span>;
  if (login.status === "active") return <StatusBadge tone="success">Active</StatusBadge>;
  if (login.status === "invited") return <StatusBadge tone="warning">Invited</StatusBadge>;
  return <StatusBadge>Disabled</StatusBadge>;
}
export const countriesText = (codes: readonly string[]) => codes.length ? codes.map(countryName).join(", ") : "Any country";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/**
 * The Partners list (issue #140), admins only: add, rename, archive and restore partners (never delete; an archived partner stays on its players but cannot be
 * assigned again), and the one-time import of the GHL Partner Access values, which only reads GHL. Assignments are made on the Players table and Player Detail.
 * Issue #268: each partner's countries, and its portal login (Invite login, Resend invite). Archiving a partner disables its login.
 */
export function PartnersPage({ initial, imported }: { initial: Partner[]; imported: PartnerImportState }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [pageSize, setPageSize] = useState(50);
  const [confirmImport, setConfirmImport] = useState(false), [importError, setImportError] = useState(""), [report, setReport] = useState<PartnerImportReport | null>(null);
  const [inviting, setInviting] = useState<Inviting | null>(null), [choosing, setChoosing] = useState<Countries | null>(null), [notice, setNotice] = useState("");

  async function send(url: string, method: string, body: unknown, fallback: string): Promise<string> {
    try {
      const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return response.ok ? "" : await failureMessage(response, fallback);
    } catch { return "We could not reach the server. Try again."; }
  }
  async function save() {
    if (!editing || busy) return;
    const name = editing.name.trim();
    if (!name) { setError("Enter the partner's name."); return; }
    setBusy(true); setError("");
    const failed = editing.partner
      ? await send(`/api/partners/${editing.partner.id}`, "PATCH", { name }, "The partner could not be saved. Try again.")
      : await send("/api/partners", "POST", { name }, "The partner could not be added. Try again.");
    setBusy(false);
    if (failed) { setError(failed); return; }
    setEditing(null); router.refresh();
  }
  async function archive(partner: Partner) {
    if (busy) return;
    setBusy(true); setError("");
    const failed = await send(`/api/partners/${partner.id}`, "PATCH", { archived: !partner.archived }, "The partner could not be saved. Try again.");
    setBusy(false);
    if (failed) setError(failed); else router.refresh();
  }
  async function invite() {
    if (!inviting || busy) return;
    const name = inviting.name.trim(), email = inviting.email.trim();
    if (!name || !email) { setError("Enter the person's name and email."); return; }
    setBusy(true); setError("");
    const failed = await send(`/api/partners/${inviting.partner.id}/login`, "POST", { action: "invite", name, email }, "The login could not be made. Try again.");
    setBusy(false);
    if (failed) { setError(failed); return; }
    setNotice(`Login made for ${inviting.partner.name}. ${email} gets an email to set a password.`); setInviting(null); router.refresh();
  }
  async function resend(partner: Partner) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    const failed = await send(`/api/partners/${partner.id}/login`, "POST", { action: "resend" }, "The invitation could not be sent. Try again.");
    setBusy(false);
    if (failed) setError(failed); else setNotice(`A new set-password link was sent for ${partner.name}.`);
  }
  async function saveCountries() {
    if (!choosing || busy) return;
    setBusy(true); setError("");
    const failed = await send(`/api/partners/${choosing.partner.id}/countries`, "PUT", { countries: choosing.countries }, "The countries could not be saved. Try again.");
    setBusy(false);
    if (failed) { setError(failed); return; }
    setChoosing(null); router.refresh();
  }
  async function runImport() {
    if (busy) return;
    setBusy(true); setImportError("");
    try {
      const response = await fetch("/api/partners/import", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) { setImportError(await failureMessage(response, "The partners could not be imported. Try again.")); return; }
      setReport((await response.json() as { report: PartnerImportReport }).report); setConfirmImport(false); router.refresh();
    } catch { setImportError("We could not reach the server. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="admin-grid">
      <h1>Partners</h1>
      <p className="muted">The partners you can assign to players on the Players table and on a player's page. Archive a partner to stop new assignments; the players that have it keep it. Every change is logged.</p>
      <div className="players-tools">
        <Button size="small" icon="plus" onClick={() => { setError(""); setEditing({ partner: null, name: "" }); }}>Add partner</Button>
        {!imported && <Button size="small" variant="secondary" icon="download" onClick={() => { setImportError(""); setConfirmImport(true); }}>Import from GHL</Button>}
      </div>
      {imported && <p className="muted">Imported from GHL on {when(imported.importedAt)}: {imported.partnersAdded} partners, {imported.linksAdded} assignments.</p>}
      {report && <Alert tone="success" title="Import done">Added {report.partnersAdded} partners and {report.linksAdded} assignments. {report.unlinked} GHL contacts with partners are not on the Players list; {report.skipped} values were skipped (over {PARTNER_NAME_MAX} characters or over the 30 per player).</Alert>}
      {error && !editing && !inviting && !choosing && <Alert tone="error">{error}</Alert>}
      {notice && <div role="status"><Alert tone="success">{notice}</Alert></div>}
      <RecordDataTable label="Partners" rows={initial} rowKey={row => row.id} recordNoun={["partner", "partners"]} emptyMessage="No partners yet. Add one, or import them from GHL." stackOnMobile
        pageSize={pageSize} onPageSizeChange={setPageSize}
        columns={[
          { key: "name", header: "Partner", render: row => row.name },
          { key: "players", header: "Players", render: row => row.players },
          { key: "status", header: "Status", render: row => row.archived ? <StatusBadge>Archived</StatusBadge> : <StatusBadge tone="success">Active</StatusBadge> },
          { key: "countries", header: "Countries", render: row => countriesText(row.countries) },
          { key: "login", header: "Login", render: row => <LoginStatus login={row.login} /> },
        ]}
        rowActions={row => <span className="ds-hub-chips">
          {!row.login && !row.archived && <Button variant="secondary" size="small" icon="user-plus" disabled={busy} onClick={() => { setError(""); setNotice(""); setInviting({ partner: row, name: "", email: "" }); }}>Invite login</Button>}
          {row.login?.status === "invited" && <Button variant="secondary" size="small" icon="mail" disabled={busy} onClick={() => void resend(row)}>Resend invite</Button>}
          <Button variant="secondary" size="small" icon="globe" disabled={busy} onClick={() => { setError(""); setChoosing({ partner: row, countries: [...row.countries] }); }}>Countries</Button>
          <Button variant="secondary" size="small" icon="edit" disabled={busy} onClick={() => { setError(""); setEditing({ partner: row, name: row.name }); }}>Rename</Button>
          <Button variant="secondary" size="small" icon="archive" disabled={busy} onClick={() => void archive(row)}>{row.archived ? "Restore" : "Archive"}</Button>
        </span>} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing.partner ? `Rename ${editing.partner.name}` : "Add partner"}>
          <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void save(); }}>
            <FormField label="Partner name" required help={`At most ${PARTNER_NAME_MAX} characters. Names are unique.`}>
              <Input name="name" maxLength={PARTNER_NAME_MAX} value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} />
            </FormField>
            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
            </ModalFooter>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        </Modal>
      )}
      {inviting && (
        <Modal open onClose={() => setInviting(null)} title={`Invite a login for ${inviting.partner.name}`} description="The person gets an email with a link to set their password. They see only the partner portal.">
          <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void invite(); }}>
            <FormField label="Name" required>
              <Input name="name" maxLength={PARTNER_LOGIN_NAME_MAX} autoComplete="off" value={inviting.name} onChange={event => setInviting({ ...inviting, name: event.target.value })} />
            </FormField>
            <FormField label="Email" required>
              <Input name="email" type="email" maxLength={254} autoComplete="off" value={inviting.email} onChange={event => setInviting({ ...inviting, email: event.target.value })} />
            </FormField>
            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setInviting(null)}>Cancel</Button>
              <Button type="submit" icon="user-plus" disabled={busy}>{busy ? "Sending…" : "Send invite"}</Button>
            </ModalFooter>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        </Modal>
      )}
      {choosing && (
        <Modal open onClose={() => setChoosing(null)} title={`Countries for ${choosing.partner.name}`} description="The countries this partner works in. With none, the partner may send opportunities in any country.">
          <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void saveCountries(); }}>
            <CountryPicker label="Countries" options={COUNTRIES} value={choosing.countries} max={PARTNER_COUNTRIES_MAX} placeholder="Any country"
              onChange={countries => setChoosing({ ...choosing, countries })} />
            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setChoosing(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
            </ModalFooter>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        </Modal>
      )}
      {confirmImport && <ConfirmModal open title="Import partners from GHL" confirmLabel="Import" busy={busy} error={importError} onConfirm={() => void runImport()} onClose={() => setConfirmImport(false)}
        description="Reads every player's Partner Access in GHL once and adds those partners and assignments here. GHL is only read, never changed. The import runs one time; after it, manage partners here." />}
    </div>
  );
}
