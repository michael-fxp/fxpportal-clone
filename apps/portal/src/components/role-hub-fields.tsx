"use client";
import { RadioGroup, SelectionDropdown } from "@fxp/design-system";
import { closerDashboardAccess, hubOptions, ROLES, roleLabels, STAFF_HUB_KEYS, STAFF_HUBS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";

export const roleOptions = ROLES.map(value => ({ value, label: roleLabels[value] }));

/** Role choice plus hub access. Admins always have every hub, so the dropdown is locked for them. Closers have no hubs, so the field is a note. */
export function RoleHubFields({ role, onRoleChange, hubs, onHubsChange, hubError }: {
  role: Role; onRoleChange: (role: Role) => void; hubs: HubKey[]; onHubsChange: (hubs: HubKey[]) => void; hubError?: string;
}) {
  const admin = role === "admin";
  return <>
    <fieldset><legend className="fxp-label">Assigned role</legend><RadioGroup name="role" value={role} onChange={value => onRoleChange(value as Role)} options={roleOptions} /></fieldset>
    {role === "closer" ? <p className="muted">Closers do not use hubs.</p> : <SelectionDropdown label="Hub access" multiple maxSelections={STAFF_HUBS.length} options={hubOptions} disabled={admin} error={hubError}
      value={admin ? [...STAFF_HUB_KEYS] : hubs} onChange={value => onHubsChange(value as HubKey[])}
      help={admin ? "Admins have every hub." : "Choose the hubs this person can open."} />}
    <p className="muted" data-closer-dashboard>Closer Dashboard: {closerDashboardAccess(role)}.</p>
  </>;
}
