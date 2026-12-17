import { redirect } from "next/navigation";
import { buttonClass } from "@fxp/design-system";
import { HUBS, canUseCloserDashboard } from "@/lib/hubs";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

/**
 * Workspace chooser: each signed-in user sees only the hubs they have access to. A closer's only hub is Closers, from their role (plans 0031, 0032).
 */
export default async function Workspaces() {
  // Issue #605: a guardian's session sees no staff session here (they act through /player/*); it goes to `/`, which sends it on.
  const user = (await session())?.user;
  if (!user) redirect("/");
  const allowed = HUBS.filter(hub => user.hubs.includes(hub.key));
  return (
    <>
      <h1 className="sr-only">Choose your workspace</h1>
      {allowed.length ? (
        <ul className="hub-grid">
          {allowed.map(hub => {
            // Administration, Closers and Highlight Editors live in this app; the others are connected as they are built.
            const href = hub.key === "administration" && can(user, "users.manage") ? "/users" : hub.key === "closers" && canUseCloserDashboard(user.role) ? "/closers" : hub.key === "highlight_editors" ? "/video/editing" : undefined;
            return (
              <li className="hub-card" key={hub.key}>
                <h2>{hub.label}</h2>
                <p className="muted">{hub.description}</p>
                {href ? <a className={buttonClass()} href={href}>Enter workspace</a> : <span className="hub-soon">Not connected yet</span>}
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">Need access to a workspace? Contact your administrator.</p>}
    </>
  );
}
