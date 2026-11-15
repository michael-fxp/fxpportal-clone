import type { Metadata } from "next";
import { Badge, Card } from "@fxp/design-system";
import { MANUAL_SUBSECTIONS, userManagement as section } from "@/data/manual/user-management";

export const metadata: Metadata = { title: "User Manual" };

/** Admin only (see `layout.tsx`). Plan 0099: the portal manual, section 1 user management per role. */
export default function Manual() {
  return (
    <div className="admin-grid">
      <h1>User Manual</h1>
      <Card>
        <h2 id={section.id}>{section.title}</h2>
        {section.intro.map(line => <p key={line}>{line}</p>)}
        <p className="muted">Last checked: {section.lastChecked}</p>
        <h3>Rules for all accounts</h3>
        <ul>{section.guards.map(line => <li key={line}>{line}</li>)}</ul>
      </Card>
      {section.roles.map(part => (
        <Card key={part.role}>
          <h2 id={`role-${part.role}`}><Badge>{part.label}</Badge></h2>
          <p>{part.summary}</p>
          {MANUAL_SUBSECTIONS.map(([key, title]) => (
            <section key={key}>
              <h3>{title}</h3>
              <ul>{(part[key] as string[]).map(line => <li key={line}>{line}</li>)}</ul>
              {part.role === "staff" && key === "access" && (
                <table>
                  <thead><tr><th>Workspace</th><th>What it opens</th><th>New staff</th></tr></thead>
                  <tbody>{section.staffWorkspaces.map(row => <tr key={row.label}><td>{row.label}</td><td>{row.opens}</td><td>{row.defaultOn ? "On" : "Off"}</td></tr>)}</tbody>
                </table>
              )}
            </section>
          ))}
        </Card>
      ))}
    </div>
  );
}
