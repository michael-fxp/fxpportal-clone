"use client";
import { useEffect, useState } from "react";
import { NavLink } from "./nav-link";
import { ActionMenu, Alert, Avatar, Card, FormField, Icon, Modal, RecordDataTable, Select } from "@fxp/design-system";
import type { DataTableColumn, TableSort } from "@fxp/design-system";
import { canUseCloserDashboard, hubLabel, roleLabels, STAFF_HUB_KEYS } from "@/lib/hubs";
import { isHighlightEditor } from "@/lib/permissions";
import { AdminPasswordResetModal } from "./admin-password-reset-modal";
import { InviteForm } from "./invite-form";
import { actionCopy, ConfirmUserAction, EditUserForm } from "./user-actions";
import type { UserAction, UserRow } from "./user-actions";
import { SEARCH_CAP } from "@/lib/search-term";

type Row = UserRow;
const roleNames: Record<string, string> = roleLabels;
/** A closer's only hub, Closers, comes from the role and is not listed here (plan 0032). */
function hubSummary(row: Row) {
  if (row.role === "closer") return <span className="muted">No workspaces</span>;
  if (row.role === "admin" || row.hubs.length === STAFF_HUB_KEYS.length) return <span className="ds-hub-chip">All workspaces</span>;
  if (!row.hubs.length) return <span className="muted">No workspaces</span>;
  return <span className="ds-hub-chips">{row.hubs.slice(0, 2).map(key => <span className="ds-hub-chip" key={key}>{hubLabel(key)}</span>)}{row.hubs.length > 2 && <span className="ds-hub-chip" title={row.hubs.slice(2).map(hubLabel).join(", ")}>+{row.hubs.length - 2}</span>}</span>;
}
/** Issue #724: the GHL user of a Highlight Editor. The name is read from GHL with the list, so a linked editor can be without it. */
function ghlUserCell(row: Row) {
  if (!isHighlightEditor(row)) return <span className="muted">—</span>;
  if (!row.ghlUserId) return <span className="muted">Not linked</span>;
  return row.ghlUserName ?? "Linked (name not loaded)";
}
const columns: DataTableColumn<Row>[] = [
  { key: "name", header: "User", sortable: true, render: row => <NavLink className="ds-table-person" href={`/users/${row.id}`}><Avatar name={row.name} seed={row.email} size="sm" className="ds-table-avatar" decorative /><span>{row.name}<small>{row.email}</small></span></NavLink> },
  { key: "role", header: "Role", sortable: true, render: row => roleNames[row.role] ?? row.role },
  { key: "hubs", header: "Workspace access", render: hubSummary },
  { key: "ghlUser", header: "GHL user", render: ghlUserCell },
  { key: "closerDashboard", header: "Closer Dashboard", render: row => canUseCloserDashboard(row.role) ? "Yes" : <span className="muted">No</span> },
  { key: "email", header: "Email address", render: row => row.email },
  { key: "createdAt", header: "Date added", sortable: true, render: row => <span className="ds-table-date"><Icon name="calendar" size={16} />{new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(row.createdAt.endsWith("Z") ? row.createdAt : row.createdAt.replace(" ", "T") + "Z"))}</span> },
  { key: "status", header: "Status", sortable: true, render: row => <span className="ds-table-status" data-status={row.status}>{row.status.charAt(0).toUpperCase() + row.status.slice(1)}</span> },
];

export function UsersPage() {
  const [data, setData] = useState<{ rows: Row[]; total: number }>({ rows: [], total: 0 });
  const [q, setQ] = useState(""), [role, setRole] = useState(""), [status, setStatus] = useState("");
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25), [sort, setSort] = useState<TableSort>({ key: "createdAt", direction: "desc" });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [inviting, setInviting] = useState(false), [editing, setEditing] = useState<Row | null>(null), [confirming, setConfirming] = useState<{ row: Row; action: UserAction } | null>(null), [resetting, setResetting] = useState<Row | null>(null), [inviteBusy, setInviteBusy] = useState(false), [notice, setNotice] = useState("");
  const reload = () => setRetry(value => value + 1);
  function finish(message: string) { setInviting(false); setEditing(null); setConfirming(null); setResetting(null); setNotice(message); reload(); }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ q, role, status, page: String(page), pageSize: String(pageSize), sort: sort.key, direction: sort.direction });
        const response = await fetch(`/api/users?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Users could not be loaded. Please try again.");
        const result = await response.json() as { rows: Row[]; total: number };
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Users could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q, role, status, page, pageSize, sort, retry]);
  function filter(set: (value: string) => void, value: string) { set(value); setPage(1); }
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Manage users</h1>
      {notice && <div role="status"><Alert>{notice}</Alert></div>}
      <Card className="users-table-card">
        <RecordDataTable label="Users" columns={columns} rows={data.rows} rowKey={row => row.id}
          search={q} searchMaxLength={SEARCH_CAP} onSearchChange={value => filter(setQ, value)} searchPlaceholder="Search users"
          onAdd={() => setInviting(true)} addLabel="Invite user"
          filters={<><FormField label="Role"><Select value={role} onChange={event => filter(setRole, event.target.value)}><option value="">All roles</option>{Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></FormField><FormField label="Status"><Select value={status} onChange={event => filter(setStatus, event.target.value)}><option value="">All statuses</option>{["invited", "active", "disabled"].map(value => <option key={value} value={value}>{value.charAt(0).toUpperCase() + value.slice(1)}</option>)}</Select></FormField></>}
          sort={sort} onSortChange={value => { setSort(value); setPage(1); }}
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["user", "users"]}
          selectable rowActions={row => <ActionMenu label={`Actions for ${row.name}`} items={[
            { label: "Edit", onSelect: () => setEditing(row) },
            ...(row.role === "player" || row.role === "parent" || row.role === "partner" ? (row.status === "invited" ? [{ label: "Resend invite", onSelect: () => setConfirming({ row, action: "resend-invite" }) }] : [])
              : [{ label: "Reset password", onSelect: () => setResetting(row) }]),
            { label: actionCopy(row, "revoke").title, onSelect: () => setConfirming({ row, action: "revoke" }) },
            { label: "Disable", tone: "danger", disabled: row.status === "disabled", onSelect: () => setConfirming({ row, action: "disable" }) },
          ]} />}
          loading={loading} error={error} onRetry={reload} emptyMessage="No users match your search or filters." />
      </Card>
      {inviting && <Modal open size="lg" title="Invite user" description="Create an account. It starts with the password shown below, made for this account only, and they must change it at first sign-in." onClose={() => { if (!inviteBusy) setInviting(false); }}>
        <InviteForm onInvited={name => finish(`Account created for ${name}. They must change the password at first sign-in.`)} onCancel={() => setInviting(false)} onBusyChange={setInviteBusy} />
      </Modal>}
      {editing && <Modal open size="lg" title="Edit user" description="Update name, email, role and workspace access." onClose={() => setEditing(null)}>
        <EditUserForm user={editing} onSaved={name => finish(`Changes saved for ${name}.`)} onCancel={() => setEditing(null)} />
      </Modal>}
      {confirming && <Modal open tone={confirming.action === "resend-invite" ? "brand" : "danger"} title={actionCopy(confirming.row, confirming.action).title} description={actionCopy(confirming.row, confirming.action).body} onClose={() => setConfirming(null)}>
        <ConfirmUserAction user={confirming.row} action={confirming.action} onDone={finish} onCancel={() => setConfirming(null)} />
      </Modal>}
      {resetting && <AdminPasswordResetModal user={resetting} onDone={finish} onCancel={() => setResetting(null)} />}
    </div>
  );
}
