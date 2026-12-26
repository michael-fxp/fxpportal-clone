import { Alert, Card } from "@fxp/design-system";
import { CONTACT_TEAM_HREF, CONTACT_TEAM_LABEL } from "@/lib/shortlist";

/**
 * Issue #502 decision 4: what a Paused or Completed migrated player sees in place of a form that changes their profile, CV or footage (Me's actions, Home's CV and
 * video steps): the read-only line and the way to the team (Messages stays open). Built from the design system.
 */
/** `children` (issue #793): what a completed player can still open, under the notice. */
export function ReadOnlyNotice({ title, line, className, children }: { title: string; line: string; className?: string; children?: React.ReactNode }) {
  return (
    <Card className={className}>
      <h2 className="section-title">{title}</h2>
      <Alert tone="info" title="Read only">{line} <a className="link" href={CONTACT_TEAM_HREF}>{CONTACT_TEAM_LABEL}</a></Alert>
      {children}
    </Card>
  );
}
