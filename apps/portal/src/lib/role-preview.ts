import { normalizePositions } from "./field-lists";
import type { PositionCode } from "./field-lists";
import { levelBlock } from "./levels";
import { fitsPositionAndPassport } from "./opportunities";
import type { LiveOpportunity, OpportunityPlayer } from "./opportunities";
import { countryName } from "./payment-plan";

/**
 * Issue #793 (epic #787): the locked roles preview a completed player sees in place of the live Opportunities, pure. Only the words below leave the server: a role's country and
 * level, never its division, salary, perks, requirements or id. The match is the live one (position, passport, the role's level or above) over the roles added in the last 30 days.
 */
export const PREVIEW_MS = 30 * 86_400_000;
export type PreviewRole = Pick<LiveOpportunity, "country" | "levelTier" | "positions" | "passport">;
/** `line`: "8 new roles for wingers", or null with no role. `roles`: "Sweden, semi pro", newest first. */
export type RolePreview = { line: string | null; roles: string[] };

const PLAYERS: Readonly<Record<PositionCode, string>> = {
  GK: "goalkeepers", RB: "right backs", CB: "centre backs", LB: "left backs", RWB: "right wing backs", LWB: "left wing backs", CDM: "defensive midfielders", CM: "central midfielders",
  CAM: "attacking midfielders", RW: "wingers", LW: "wingers", ST: "strikers",
};
/** "wingers", "wingers and strikers", "right backs, centre backs and left backs". */
function playersText(positions: readonly string[]): string {
  const names = [...new Set(normalizePositions(positions).codes.map(code => PLAYERS[code]))];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
}

export function rolePreview(roles: readonly PreviewRole[], player: OpportunityPlayer): RolePreview {
  const matching = roles.filter(role => fitsPositionAndPassport(role, player) && !levelBlock(player.tier, role.levelTier));
  return {
    line: matching.length ? `${matching.length} new ${matching.length === 1 ? "role" : "roles"} for ${playersText(player.positions)}` : null,
    roles: matching.map(role => `${countryName(role.country)}, ${role.levelTier.toLowerCase()}`),
  };
}
