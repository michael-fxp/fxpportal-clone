import { Card, ToneChip } from "@fxp/design-system";
import type { AppEnvironment } from "@/lib/version";

/** The Settings "About" card (plan 0048): the portal name, version and, since plan 0055, the environment (production, staging or local), for every signed-in user. */
export function AboutCard({ version, environment }: { version: string; environment: AppEnvironment }) {
  return (
    <Card className="settings-about-card">
      <h2>About</h2>
      <div className="settings-about__row">
        <span className="settings-about__name">FUTXPERFORM Portal</span>
        <span className="settings-about__version fxp-figure">v{version}</span>
        <ToneChip tone="neutral">{environment}</ToneChip>
      </div>
    </Card>
  );
}
