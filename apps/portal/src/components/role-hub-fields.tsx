"use client";
import { SegmentedControl, SelectionDropdown } from "@fxp/design-system";
import { allHubOptions, HUB_KEYS, hubOptions, MANAGED_ROLES, roleLabels, STAFF_HUBS } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";

export const roleOptions = MANAGED_ROLES.map(value => ({ value, label: roleLabels[value] }));

/** Role choice plus hub access. Admins always have every hub and a closer always has Closers, so the dropdown is locked for them (plan 0032). */
export function RoleHubFields({ role, onRoleChange, hubs, onHubsChange, hubError }: {
  role: Role; onRoleChange: (role: Role) => void; hubs: HubKey[]; onHubsChange: (hubs: HubKey[]) => void; hubError?: string;
}) {
  const admin = role === "admin", locked = admin || role === "closer";
  return <>
    <div><span className="fxp-label" aria-hidden="true">Assigned role</span><SegmentedControl label="Assigned role" value={role} clearable={false} onChange={value => { if (value) onRoleChange(value); }} options={roleOptions} /></div>
    <SelectionDropdown label="Workspace access" multiple maxSelections={locked ? HUB_KEYS.length : STAFF_HUBS.length} options={locked ? allHubOptions : hubOptions} disabled={locked} error={hubError}
      value={admin ? [...HUB_KEYS] : role === "closer" ? ["closers"] : hubs} onChange={value => onHubsChange(value as HubKey[])}
      help={admin ? "Admins have every workspace." : role === "closer" ? "Closers always have the Closers workspace." : "Choose the workspaces this person can open."} />
  </>;
}
