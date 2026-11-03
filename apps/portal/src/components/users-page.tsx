"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ActionMenu, Alert, Card, FormField, Icon, Modal, RecordDataTable, Select } from "@fxp/design-system";
import type { DataTableColumn, TableSort } from "@fxp/design-system";
import { canUseCloserDashboard, hubLabel, roleLabels, STAFF_HUB_KEYS } from "@/lib/hubs";
import { InviteForm } from "./invite-form";
import { actionCopy, ConfirmUserAction, EditUserForm } from "./user-actions";
import type { UserAction, UserRow } from "./user-actions";

type Row = UserRow;
const roleNames: Record<string, string> = roleLabels;
/** A closer's only hub, Closers, comes from the role and is not listed here (plan 0032). */
function hubSummary(row: Row) {
  if (row.role === "closer") return <span className="muted">No hubs</span>;
  if (row.role === "admin" || row.hubs.length === STAFF_HUB_KEYS.length) return <span className="ds-hub-chip">All hubs</span>;
  if (!row.hubs.length) return <span className="muted">No hubs</span>;
  return <span className="ds-hub-chips">{row.hubs.slice(0, 2).map(key => <span className="ds-hub-chip" key={key}>{hubLabel(key)}</span>)}{row.hubs.length > 2 && <span className="ds-hub-chip" title={row.hubs.slice(2).map(hubLabel).join(", ")}>+{row.hubs.length - 2}</span>}</span>;
}
const columns: DataTableColumn<Row>[] = [
  { key: "name", header: "User", sortable: true, render: row => <Link className="ds-table-person" href={`/users/${row.id}`}><span className="ds-table-avatar" aria-hidden="true">{row.name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}</span><span>{row.name}<small>{row.email}</small></span></Link> },
  { key: "role", header: "Role", sortable: true, render: row => roleNames[row.role] ?? row.role },
  { key: "hubs", header: "Hub access", render: hubSummary },
  { key: "closerDashboard", header: "Closer Dashboard", render: row => canUseCloserDashboard(row.role) ? "Yes" : <span className="muted">No</span> },
  { key: "email", header: "Email address", render: row => row.email },
  { key: "createdAt", header: "Date added", sortable: true, render: row => <span className="ds-table-date"><Icon name="calendar" size={16} />{new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(row.createdAt.endsWith("Z") ? row.createdAt : row.createdAt.replace(" ", "T") + "Z"))}</span> },
  { key: "status", header: "Status", sortable: true, render: row => <span className="ds-table-status" data-status={row.status}>{row.status.charAt(0).toUpperCase() + row.status.slice(1)}</span> },
];

export function UsersPage({ defaultPassword }: { defaultPassword: string }) {
  const [data, setData] = useState<{ rows: Row[]; total: number }>({ rows: [], total: 0 });
  const [q, setQ] = useState(""), [role, setRole] = useState(""), [status, setStatus] = useState("");
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25), [sort, setSort] = useState<TableSort>({ key: "createdAt", direction: "desc" });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [inviting, setInviting] = useState(false), [editing, setEditing] = useState<Row | null>(null), [confirming, setConfirming] = useState<{ row: Row; action: UserAction } | null>(null), [notice, setNotice] = useState("");
  const reload = () => setRetry(value => value + 1);
  function finish(message: string) { setInviting(false); setEditing(null); setConfirming(null); setNotice(message); reload(); }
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
      <div className="page-title"><p className="muted">Account administration</p><h1>Manage users</h1></div>
      {notice && <div role="status"><Alert>{notice}</Alert></div>}
      <Card className="users-table-card">
        <RecordDataTable label="Users" columns={columns} rows={data.rows} rowKey={row => row.id}
          search={q} onSearchChange={value => filter(setQ, value)} searchPlaceholder="Search users"
          onAdd={() => setInviting(true)} addLabel="Invite user"
          filters={<><FormField label="Role"><Select value={role} onChange={event => filter(setRole, event.target.value)}><option value="">All roles</option>{Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></FormField><FormField label="Status"><Select value={status} onChange={event => filter(setStatus, event.target.value)}><option value="">All statuses</option>{["invited", "active", "disabled"].map(value => <option key={value} value={value}>{value.charAt(0).toUpperCase() + value.slice(1)}</option>)}</Select></FormField></>}
          sort={sort} onSortChange={value => { setSort(value); setPage(1); }}
          page={page} pages={Math.max(1, Math.ceil(data.total / pageSize))} total={data.total} onPageChange={setPage}
          pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} recordNoun={["user", "users"]}
          selectable rowActions={row => <ActionMenu label={`Actions for ${row.name}`} items={[
            { label: "Edit", onSelect: () => setEditing(row) },
            ...(row.role === "player" ? (row.status === "invited" ? [{ label: "Resend invite", onSelect: () => setConfirming({ row, action: "resend-invite" }) }] : [])
              : [{ label: "Reset to default password", onSelect: () => setConfirming({ row, action: "reset-password" }) }]),
            { label: actionCopy(row, "revoke").title, onSelect: () => setConfirming({ row, action: "revoke" }) },
            { label: "Disable", tone: "danger", disabled: row.status === "disabled", onSelect: () => setConfirming({ row, action: "disable" }) },
          ]} />}
          loading={loading} error={error} onRetry={reload} emptyMessage="No users match your search or filters." />
      </Card>
      {inviting && <Modal open size="lg" icon="user-plus" title="Invite user" description="Create an account. It starts with the default password shown below, and they must change it at first sign-in." onClose={() => setInviting(false)}>
        <InviteForm defaultPassword={defaultPassword} onInvited={name => finish(`Account created for ${name}. They sign in with the default password and must change it at first sign-in.`)} onCancel={() => setInviting(false)} />
      </Modal>}
      {editing && <Modal open size="lg" icon="edit" title="Edit user" description="Update name, email, role and hub access." onClose={() => setEditing(null)}>
        <EditUserForm user={editing} onSaved={name => finish(`Changes saved for ${name}.`)} onCancel={() => setEditing(null)} />
      </Modal>}
      {confirming && <Modal open icon={confirming.action === "resend-invite" ? "info" : "warning"} tone={confirming.action === "resend-invite" ? "brand" : "danger"} title={actionCopy(confirming.row, confirming.action).title} description={actionCopy(confirming.row, confirming.action).body} onClose={() => setConfirming(null)}>
        <ConfirmUserAction user={confirming.row} action={confirming.action} onDone={finish} onCancel={() => setConfirming(null)} />
      </Modal>}
    </div>
  );
}
