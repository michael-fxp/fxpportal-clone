import Link from "next/link";
import { Alert, Card, Icon, StatusBadge, buttonClass } from "@fxp/design-system";
import { WIZARD_STEPS, openingStep, wizardSteps } from "@/lib/player-wizard";
import { ownPlayerPage } from "@/server/own-player-page";

export const dynamic = "force-dynamic";

/** The player's slim Home (issue #143): where the wizard's X goes. The current step, Continue setup (the wizard) and My profile. */
export default async function PlayerHome() {
  const { detail, failure } = await ownPlayerPage();
  const steps = wizardSteps(detail
    ? { onboarding: detail.journey?.onboarding ?? null, cv: detail.cv?.status ?? null, video: detail.journey?.video ?? null, ghlVideo: !!detail.player.videoUrl }
    : { onboarding: "pending_review", cv: null, video: null });
  const id = openingStep(steps), index = WIZARD_STEPS.findIndex(step => step.id === id), step = steps[index];
  const allDone = steps.slice(0, 3).every(item => item.phase === "done");
  return (
    <div className="admin-grid player-home">
      <h1 className="section-title">Home</h1>
      {failure && <Alert tone="error">{failure}</Alert>}
      <Card>
        <p className="muted">{allDone ? "Your setup" : `Step ${index + 1} of ${steps.length}`}</p>
        <h2 className="player-home__step">{allDone ? "Your CV and video are done" : step.title} {!allDone && <StatusBadge tone={step.phase === "waiting" ? "info" : "warning"}>{step.phase === "waiting" ? "With the team" : "Your turn"}</StatusBadge>}</h2>
        {!detail && !failure && <p>Your profile is being set up. If you need anything in the meantime, contact the FutXPerform team using the details in your Welcome guide.</p>}
        <div className="player-home__links">
          <Link className={buttonClass()} href={`/player?step=${id}`}>Continue setup <Icon name="arrow-right" size={16} /></Link>
          <Link className={buttonClass({ variant: "secondary" })} href="/player/profile"><Icon name="user" size={16} /> My profile</Link>
        </div>
      </Card>
    </div>
  );
}
