import { Card, Skeleton } from "@fxp/design-system";
import { can } from "@/lib/permissions";
import { sectionUser } from "@/server/app-gate";
import type { SectionGuard } from "@/server/app-gate";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { guardianCardState } from "@/server/guardian";
import { GuardianCard } from "./guardian-card";

/**
 * Issue #539 (PRD #535, decisions 3, 4, 6 and 11): the Settings page's streamed section. The guardian card is the only part of Settings that needs the player's GHL
 * contact, so it streams in its own Suspense (`GUARDIAN_PLACEHOLDER`); the other cards paint with the shell. It runs the per-request guard (`sectionUser`; a test passes
 * its own `guard`) itself. The contact comes copy first (`guardianCardState`): GHL is read live only with no D1 copy, and only here.
 */
export async function GuardianSection({ guard = sectionUser }: { guard?: SectionGuard } = {}) {
  const user = await guard({ unlocked: true });
  if (!user || !can(user, "player.self")) return null;
  return <GuardianCard state={await guardianCardState(await db(), user, ghlConfig)} />;
}

/** One form field's placeholder: the label line and the 44 px control. */
const field = (key: string) => <div key={key} className="settings-guardian-loading__field"><Skeleton variant="line" height={16} width="30%" /><Skeleton height={44} /></div>;

/**
 * The guardian card's placeholder, fitted to the card (decision 4): the title, the one-line reason, the 4 fields, the consent tick with its link and the Save button,
 * in the same `Card` with the same class, so the cards under it do not move when it arrives.
 */
export const GUARDIAN_PLACEHOLDER = (
  <Card className="settings-guardian-card settings-guardian-loading">
    <div aria-busy="true" className="fxp-stack">
      <Skeleton variant="line" height={28} width="30%" label="Loading your guardian details" />
      <Skeleton variant="line" height={20} width="80%" />
      {["name", "email", "phone", "relationship"].map(field)}
      <Skeleton variant="line" height={20} width="70%" />
      <Skeleton variant="line" height={18} width="25%" />
      <Skeleton height={40} width={88} />
    </div>
  </Card>
);
