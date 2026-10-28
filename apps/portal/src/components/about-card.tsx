import { Card } from "@fxp/design-system";

/** The Settings "About" card (plan 0048): the portal name and version, for every signed-in user. */
export function AboutCard({ version }: { version: string }) {
  return (
    <Card>
      <h2>About</h2>
      <p className="muted">FutXPerform Portal</p>
      <p className="muted">Version {version}</p>
    </Card>
  );
}
