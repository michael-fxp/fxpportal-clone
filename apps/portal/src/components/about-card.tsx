import { Card } from "@fxp/design-system";
import type { AppEnvironment } from "@/lib/version";

/** The Settings "About" card (plan 0048): the portal name, version and, since plan 0055, the environment (production, staging or local), for every signed-in user. */
export function AboutCard({ version, environment }: { version: string; environment: AppEnvironment }) {
  return (
    <Card>
      <h2>About</h2>
      <p className="muted">FutXPerform Portal</p>
      <p className="muted">Version {version}</p>
      <p className="muted">Environment {environment}</p>
    </Card>
  );
}
