import { redirect } from "next/navigation";
import { HUBS } from "@/lib/hubs";
import { session } from "@/server/auth";

/** Workspace chooser: each signed-in user sees only the hubs they have access to. Closers have none, so they go to Onboarding. */
export default async function Workspaces() {
  const current = await session(), user = current!.user;
  if (user.role === "closer") redirect("/onboarding");
  const allowed = HUBS.filter(hub => user.hubs.includes(hub.key));
  return (
    <>
      <div className="page-title"><p className="muted">Signed in as {user.name}</p><h1>Choose your workspace</h1></div>
      {allowed.length ? (
        <ul className="hub-grid">
          {allowed.map(hub => {
            // Only the administration hub lives in this app; the others are connected as they are built.
            const href = hub.key === "administration" && user.role === "admin" ? "/users" : undefined;
            return (
              <li className="hub-card" key={hub.key}>
                <h2>{hub.label}</h2>
                <p className="muted">{hub.description}</p>
                {href ? <a className="btn" href={href}>Enter workspace</a> : <span className="hub-soon">Not connected yet</span>}
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">Need access to a workspace? Contact your administrator.</p>}
    </>
  );
}
