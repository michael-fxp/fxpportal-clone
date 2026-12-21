"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionMenu, Alert, Button, Card, ConfirmModal, CountryPicker, Dropdown, FormField, Icon, Input, Modal, ModalFooter, RecordDataTable } from "@fxp/design-system";
import type { ActionMenuEntry, DataTableColumn } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { COUNTRIES, countryName } from "@/lib/payment-plan";
import { PARTNER_COUNTRIES_MAX, PARTNER_LOGIN_NAME_MAX, PARTNER_NAME_MAX, PARTNER_ROW_STATUSES, PARTNER_STATUS_LABELS, filterPartners, partnerRowStatus } from "@/lib/partners";
import type { Partner, PartnerImportReport, PartnerImportState, PartnerLogin } from "@/lib/partners";

/** Issue #268: the login of a partner in words. No login, or its status. */
export function LoginStatus({ login }: { login: PartnerLogin | null }) {
  if (!login) return <span className="muted">No login</span>;
  return <span className="ds-table-status" data-status={login.status}>{PARTNER_STATUS_LABELS[login.status]}</span>;
}
/** Issue #398: the one status chip of a row (Archived, Disabled, Active, Invited or No login), in the Users table's tones. */
export function PartnerStatus({ partner }: { partner: Pick<Partner, "archived" | "login"> }) {
  const status = partnerRowStatus(partner);
  return <span className="ds-table-status" data-status={status}>{PARTNER_STATUS_LABELS[status]}</span>;
}
export const countriesText = (codes: readonly string[]) => codes.length ? codes.map(countryName).join(", ") : "Any country";
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const day = (iso: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(iso));

const columns: DataTableColumn<Partner>[] = [
  { key: "name", header: "Partner", render: row => <strong>{row.name}</strong> },
  { key: "countries", header: "Countries", render: row => row.countries.length ? countriesText(row.countries) : <span className="muted">Any country</span> },
  { key: "login", header: "Login", render: row => row.login ? <span className="ds-table-person"><span>{row.login.name}<small>{row.login.email}</small></span></span> : <span className="muted">No login</span> },
  { key: "status", header: "Status", render: row => <PartnerStatus partner={row} /> },
  { key: "updatedAt", header: "Updated", render: row => <span className="ds-table-date"><Icon name="calendar" size={16} />{day(row.updatedAt)}</span> },
];

/** The Add partner modal (issue #398): a partner, its countries and an optional login, saved in one step. `created` is the partner once its POST went through. */
type Adding = { name: string; countries: string[]; loginName: string; loginEmail: string; created: Partner | null; countriesSaved: boolean };
type Editing = { partner: Partner; name: string; countries: string[] };
type Inviting = { partner: Partner; name: string; email: string };
type Confirming = { partner: Partner; action: "disable" | "archive" };

async function send(url: string, method: string, body: unknown, fallback: string): Promise<{ failed: string; data?: unknown }> {
  try {
    const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) return { failed: await failureMessage(response, fallback) };
    return { failed: "", data: await response.json().catch(() => undefined) };
  } catch { return { failed: "We could not reach the server. Try again." }; }
}
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * The Partners list (issue #140), admins only: partners are never deleted; an archived partner stays on its players but cannot be assigned again. The one-time
 * import of the GHL Partner Access values only reads GHL. Assignments are made on the Players table and Player Detail.
 * Issue #268: each partner's countries and portal login. Issue #398: one table as on Users (search, Status and Country filters, one status chip), one Add partner
 * modal (name, countries and an optional login, in one save), and a row menu: Edit, Invite login or Resend invite, Disable or Enable login, Archive or Restore.
 * Disable and Archive ask first. Archiving a partner disables its login.
 */
export function PartnersPage({ initial, imported }: { initial: Partner[]; imported: PartnerImportState }) {
  const router = useRouter();
  const [q, setQ] = useState(""), [status, setStatus] = useState(""), [country, setCountry] = useState(""), [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const [adding, setAdding] = useState<Adding | null>(null), [editing, setEditing] = useState<Editing | null>(null), [inviting, setInviting] = useState<Inviting | null>(null), [confirming, setConfirming] = useState<Confirming | null>(null);
  const [confirmImport, setConfirmImport] = useState(false), [importError, setImportError] = useState(""), [report, setReport] = useState<PartnerImportReport | null>(null);
  const rows = filterPartners(initial, { q, status, country }), pages = Math.max(1, Math.ceil(rows.length / pageSize)), shown = Math.min(page, pages);
  const listed = [...new Set(initial.flatMap(partner => partner.countries))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const filter = (set: (value: string) => void, value: string) => { set(value); setPage(1); };
  const start = () => { setError(""); setNotice(""); };
  const modalOpen = !!(adding || editing || inviting || confirming);

  async function add() {
    if (!adding || busy) return;
    const name = adding.name.trim(), loginName = adding.loginName.trim(), loginEmail = adding.loginEmail.trim();
    if (!name) { setError("Enter the partner's name."); return; }
    if (!!loginName !== !!loginEmail) { setError("For a login, enter the person's name and email. Leave both empty to add the partner with no login."); return; }
    setBusy(true); setError("");
    try {
      let partner = adding.created, countriesSaved = adding.countriesSaved;
      if (!partner) {
        const made = await send("/api/partners", "POST", { name }, "The partner could not be added. Try again.");
        if (made.failed) { setError(made.failed); return; }
        partner = (made.data as { partner: Partner }).partner;
        setAdding(current => current && { ...current, created: partner });
        router.refresh();
      }
      if (!countriesSaved && adding.countries.length) {
        const saved = await send(`/api/partners/${partner.id}/countries`, "PUT", { countries: adding.countries }, "The countries could not be saved. Try again.");
        if (saved.failed) { setError(`${partner.name} was added, but ${saved.failed.charAt(0).toLowerCase()}${saved.failed.slice(1)}`); return; }
      }
      countriesSaved = true;
      setAdding(current => current && { ...current, created: partner, countriesSaved });
      if (loginEmail) {
        const invited = await send(`/api/partners/${partner.id}/login`, "POST", { action: "invite", name: loginName, email: loginEmail }, "The login could not be made. Try again.");
        if (invited.failed) { router.refresh(); setError(`${partner.name} was added, but the invite was not sent: ${invited.failed} Try again here, or close this and use Invite login on its row.`); return; }
      }
      setAdding(null); router.refresh();
      setNotice(loginEmail ? `${partner.name} added. ${loginEmail} gets an email to set a password.` : `${partner.name} added with no login.`);
    } finally { setBusy(false); }
  }
  async function saveEdit() {
    if (!editing || busy) return;
    const name = editing.name.trim(), { partner } = editing;
    if (!name) { setError("Enter the partner's name."); return; }
    setBusy(true); setError("");
    try {
      if (name !== partner.name) {
        const renamed = await send(`/api/partners/${partner.id}`, "PATCH", { name }, "The partner could not be saved. Try again.");
        if (renamed.failed) { setError(renamed.failed); return; }
      }
      if (!sameList(editing.countries, partner.countries)) {
        const saved = await send(`/api/partners/${partner.id}/countries`, "PUT", { countries: editing.countries }, "The countries could not be saved. Try again.");
        if (saved.failed) { router.refresh(); setError(saved.failed); return; }
      }
      setEditing(null); setNotice(`Changes saved for ${name}.`); router.refresh();
    } finally { setBusy(false); }
  }
  async function invite() {
    if (!inviting || busy) return;
    const name = inviting.name.trim(), email = inviting.email.trim();
    if (!name || !email) { setError("Enter the person's name and email."); return; }
    setBusy(true); setError("");
    const { failed } = await send(`/api/partners/${inviting.partner.id}/login`, "POST", { action: "invite", name, email }, "The login could not be made. Try again.");
    setBusy(false);
    if (failed) { setError(failed); return; }
    setNotice(`Login made for ${inviting.partner.name}. ${email} gets an email to set a password.`); setInviting(null); router.refresh();
  }
  /** Resend invite, Enable login and Restore: no confirmation (nothing is taken away). */
  async function act(partner: Partner, action: "resend" | "enable" | "restore") {
    if (busy) return;
    start(); setBusy(true);
    const result = action === "restore"
      ? await send(`/api/partners/${partner.id}`, "PATCH", { archived: false }, "The partner could not be saved. Try again.")
      : await send(`/api/partners/${partner.id}/login`, "POST", { action }, action === "resend" ? "The invitation could not be sent. Try again." : "The login could not be enabled. Try again.");
    setBusy(false);
    if (result.failed) { setError(result.failed); return; }
    const enabled = (result.data as { status?: string } | undefined)?.status;
    setNotice(action === "resend" ? `A new set-password link was sent for ${partner.name}.`
      : action === "restore" ? `${partner.name} restored. Its login stays disabled until you enable it.`
      : enabled === "invited" ? `The login of ${partner.name} is enabled. It never set a password, so a new set-password link was sent.` : `The login of ${partner.name} is enabled. They can sign in again.`);
    router.refresh();
  }
  async function runConfirming() {
    if (!confirming || busy) return;
    const { partner, action } = confirming;
    setBusy(true); setError("");
    const { failed } = action === "archive"
      ? await send(`/api/partners/${partner.id}`, "PATCH", { archived: true }, "The partner could not be archived. Try again.")
      : await send(`/api/partners/${partner.id}/login`, "POST", { action: "disable" }, "The login could not be disabled. Try again.");
    setBusy(false);
    if (failed) { setError(failed); return; }
    setConfirming(null); router.refresh();
    setNotice(action === "archive" ? `${partner.name} archived.${partner.login && partner.login.status !== "disabled" ? " Its login is disabled." : ""}` : `The login of ${partner.name} is disabled. Their sessions have ended.`);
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
  function menu(row: Partner): ActionMenuEntry[] {
    const login = row.login?.status;
    return [
      { label: "Edit", onSelect: () => { start(); setEditing({ partner: row, name: row.name, countries: [...row.countries] }); } },
      ...(!row.archived && !row.login ? [{ label: "Invite login", onSelect: () => { start(); setInviting({ partner: row, name: "", email: "" }); } }] : []),
      ...(!row.archived && login === "invited" ? [{ label: "Resend invite", onSelect: () => void act(row, "resend") }] : []),
      ...(!row.archived && (login === "active" || login === "invited") ? [{ label: "Disable login", tone: "danger" as const, onSelect: () => { start(); setConfirming({ partner: row, action: "disable" }); } }] : []),
      ...(!row.archived && login === "disabled" ? [{ label: "Enable login", onSelect: () => void act(row, "enable") }] : []),
      { divider: true },
      row.archived ? { label: "Restore", onSelect: () => void act(row, "restore") } : { label: "Archive", tone: "danger" as const, onSelect: () => { start(); setConfirming({ partner: row, action: "archive" }); } },
    ];
  }

  return (
    <div className="admin-grid">
      <h1 className="sr-only">Partners</h1>
      <p className="muted">The partners you can assign to players on the Players table and on a player&apos;s page. Archive a partner to stop new assignments; the players that have it keep it. Every change is logged.</p>
      {!imported && <div className="players-tools"><Button size="small" variant="secondary" icon="download" onClick={() => { setImportError(""); setConfirmImport(true); }}>Import from GHL</Button></div>}
      {imported && <p className="muted">Imported from GHL on {when(imported.importedAt)}: {imported.partnersAdded} partners, {imported.linksAdded} assignments.</p>}
      {report && <Alert tone="success" title="Import done">Added {report.partnersAdded} partners and {report.linksAdded} assignments. {report.unlinked} GHL contacts with partners are not on the Players list; {report.skipped} values were skipped (over {PARTNER_NAME_MAX} characters or over the 30 per player).</Alert>}
      {error && !modalOpen && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      <Card className="users-table-card">
        <RecordDataTable label="Partners" columns={columns} rows={rows.slice((shown - 1) * pageSize, shown * pageSize)} rowKey={row => row.id} stackOnMobile
          search={q} onSearchChange={value => filter(setQ, value)} searchPlaceholder="Search partners"
          onAdd={() => { start(); setAdding({ name: "", countries: [], loginName: "", loginEmail: "", created: null, countriesSaved: false }); }} addLabel="Add partner"
          filters={<>
            <FormField label="Status"><Dropdown name="status" value={status} onChange={value => filter(setStatus, value)} options={[{ value: "", label: "All statuses" }, ...PARTNER_ROW_STATUSES.map(value => ({ value, label: PARTNER_STATUS_LABELS[value] }))]} /></FormField>
            <FormField label="Country"><Dropdown name="country" value={country} onChange={value => filter(setCountry, value)} options={[{ value: "", label: "All countries" }, ...listed.map(code => ({ value: code, label: countryName(code) }))]} /></FormField>
          </>}
          activeFilters={(status ? 1 : 0) + (country ? 1 : 0)}
          page={shown} pages={pages} total={rows.length} onPageChange={setPage}
          pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["partner", "partners"]}
          rowActions={row => <ActionMenu label={`Actions for ${row.name}`} items={menu(row)} />}
          emptyMessage={initial.length ? "No partners match your search or filters." : "No partners yet. Add one, or import them from GHL."} />
      </Card>
      {adding && (
        <Modal open size="lg" onClose={() => { if (!busy) { setAdding(null); if (adding.created) router.refresh(); } }} title="Add partner" description="The partner, the countries it works in and, if you like, a login. The person gets an email to set a password and sees only the partner portal.">
          <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void add(); }}>
            <FormField label="Partner name" required help={adding.created ? "Added. Change the name later with Edit." : `At most ${PARTNER_NAME_MAX} characters. Names are unique.`}>
              <Input name="name" maxLength={PARTNER_NAME_MAX} readOnly={!!adding.created} value={adding.name} onChange={event => setAdding({ ...adding, name: event.target.value })} />
            </FormField>
            <CountryPicker label="Countries" options={COUNTRIES} value={adding.countries} max={PARTNER_COUNTRIES_MAX} placeholder="Any country" disabled={adding.countriesSaved}
              onChange={countries => setAdding({ ...adding, countries })} />
            <fieldset className="fxp-stack partner-login-fields">
              <legend>Login (optional)</legend>
              <p className="muted">Leave both empty to add the partner with no login. You can invite one later from its row.</p>
              <FormField label="Name">
                <Input name="loginName" maxLength={PARTNER_LOGIN_NAME_MAX} autoComplete="off" value={adding.loginName} onChange={event => setAdding({ ...adding, loginName: event.target.value })} />
              </FormField>
              <FormField label="Email">
                <Input name="loginEmail" type="email" maxLength={254} autoComplete="off" value={adding.loginEmail} onChange={event => setAdding({ ...adding, loginEmail: event.target.value })} />
              </FormField>
            </fieldset>
            <ModalFooter>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => { setAdding(null); if (adding.created) router.refresh(); }}>{adding.created ? "Close" : "Cancel"}</Button>
              <Button type="submit" icon={adding.loginEmail.trim() ? "user-plus" : "plus"} disabled={busy}>{busy ? "Saving…" : adding.created ? "Try again" : adding.loginEmail.trim() ? "Add and send invite" : "Add partner"}</Button>
            </ModalFooter>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        </Modal>
      )}
      {editing && (
        <Modal open size="lg" onClose={() => { if (!busy) setEditing(null); }} title={`Edit ${editing.partner.name}`} description="The partner's name and the countries it works in. With no country, the partner may send opportunities in any country.">
          <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void saveEdit(); }}>
            <FormField label="Partner name" required help={`At most ${PARTNER_NAME_MAX} characters. Names are unique.`}>
              <Input name="name" maxLength={PARTNER_NAME_MAX} value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} />
            </FormField>
            <CountryPicker label="Countries" options={COUNTRIES} value={editing.countries} max={PARTNER_COUNTRIES_MAX} placeholder="Any country"
              onChange={countries => setEditing({ ...editing, countries })} />
            <ModalFooter>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
            </ModalFooter>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        </Modal>
      )}
      {inviting && (
        <Modal open onClose={() => { if (!busy) setInviting(null); }} title={`Invite a login for ${inviting.partner.name}`} description="The person gets an email with a link to set their password. They see only the partner portal.">
          <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void invite(); }}>
            <FormField label="Name" required>
              <Input name="name" maxLength={PARTNER_LOGIN_NAME_MAX} autoComplete="off" value={inviting.name} onChange={event => setInviting({ ...inviting, name: event.target.value })} />
            </FormField>
            <FormField label="Email" required>
              <Input name="email" type="email" maxLength={254} autoComplete="off" value={inviting.email} onChange={event => setInviting({ ...inviting, email: event.target.value })} />
            </FormField>
            <ModalFooter>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setInviting(null)}>Cancel</Button>
              <Button type="submit" icon="user-plus" disabled={busy}>{busy ? "Sending…" : "Send invite"}</Button>
            </ModalFooter>
            {error && <Alert tone="error">{error}</Alert>}
          </form>
        </Modal>
      )}
      {confirming && <ConfirmModal open tone="danger" busy={busy} error={error} onConfirm={() => void runConfirming()} onClose={() => setConfirming(null)}
        title={confirming.action === "archive" ? `Archive ${confirming.partner.name}?` : `Disable the login of ${confirming.partner.name}?`}
        confirmLabel={confirming.action === "archive" ? "Archive" : "Disable login"}
        description={confirming.action === "archive"
          ? `It can no longer be assigned to players; the players that have it keep it. Partners are never deleted: you can restore it later.${confirming.partner.login && confirming.partner.login.status !== "disabled" ? " Its login is disabled and its sessions end." : ""}`
          : `${confirming.partner.login?.email ?? "The login"} can no longer sign in. Their open sessions end and any set-password link stops working. You can enable the login again later.`} />}
      {confirmImport && <ConfirmModal open title="Import partners from GHL" confirmLabel="Import" busy={busy} error={importError} onConfirm={() => void runImport()} onClose={() => setConfirmImport(false)}
        description="Reads every player's Partner Access in GHL once and adds those partners and assignments here. GHL is only read, never changed. The import runs one time; after it, manage partners here." />}
    </div>
  );
}
