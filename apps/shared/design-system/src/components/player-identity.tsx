import type { ReactNode } from "react";
import { cx } from "./utils";

/** A country the player is eligible to play for: an ISO 3166-1 alpha-2 code and its name. */
export type PlayerCountry = { code: string; name: string };
/** The player's playing position: a short code ("CM") and its full name ("Central Midfielder"). */
export type PlayerPosition = { code: string; name: string };

/** Home nations with their own flag in flag-icons; matched on the country name, as the passport answer gives "England" while the ISO code is GB. */
const HOME_NATIONS: Record<string, string> = { england: "gb-eng", scotland: "gb-sct", wales: "gb-wls" };
/** The flag-icons code of a country ("gb-eng" for England, Scotland and Wales; else the lowercase ISO alpha-2), or "" when the code is not two letters. */
export function flagIconCode(country: PlayerCountry): string {
  const nation = HOME_NATIONS[country.name.trim().toLowerCase()] ?? HOME_NATIONS[country.code.trim().toLowerCase()];
  if (nation) return nation;
  const iso = country.code.trim().toLowerCase();
  return /^[a-z]{2}$/.test(iso) ? iso : "";
}

/** A spot on the mini pitch: the code, its full name and the dot's centre in the 28x20 view box (own goal on the left, attacking right; left-sided positions on the top flank). */
export type PitchSpot = { code: string; name: string; x: number; y: number };
const L = 4, C = 10, R = 16;
const SPOTS: readonly (PitchSpot & { aliases?: readonly string[] })[] = [
  { code: "GK", name: "Goalkeeper", x: 3, y: C, aliases: ["keeper", "goalie"] },
  { code: "SW", name: "Sweeper", x: 5.5, y: C },
  { code: "CB", name: "Centre Back", x: 7, y: C, aliases: ["center back", "central defender", "centre half", "center half", "defender"] },
  { code: "LB", name: "Left Back", x: 7.5, y: L },
  { code: "RB", name: "Right Back", x: 7.5, y: R },
  { code: "LWB", name: "Left Wing Back", x: 10.5, y: L },
  { code: "RWB", name: "Right Wing Back", x: 10.5, y: R },
  { code: "CDM", name: "Defensive Midfielder", x: 10.5, y: C, aliases: ["dm", "holding midfielder", "central defensive midfielder"] },
  { code: "CM", name: "Central Midfielder", x: 14, y: C, aliases: ["centre midfielder", "center midfielder", "midfielder"] },
  { code: "LM", name: "Left Midfielder", x: 14, y: L },
  { code: "RM", name: "Right Midfielder", x: 14, y: R },
  { code: "CAM", name: "Attacking Midfielder", x: 17.5, y: C, aliases: ["am", "central attacking midfielder", "number 10"] },
  { code: "LW", name: "Left Winger", x: 20.5, y: L, aliases: ["left wing"] },
  { code: "RW", name: "Right Winger", x: 20.5, y: R, aliases: ["right wing"] },
  { code: "CF", name: "Centre Forward", x: 20.5, y: C, aliases: ["center forward", "forward"] },
  { code: "ST", name: "Striker", x: 23, y: C, aliases: ["attacker"] },
];
const norm = (value: string) => value.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
/** The pitch spot of a position, matched on the code, the full name or a common alias ("CM", "Central Midfielder", "centre midfielder"); undefined when unknown. */
export function pitchSpot(position: string | PlayerPosition | undefined): PitchSpot | undefined {
  const values = position === undefined ? [] : typeof position === "string" ? [position] : [position.code, position.name];
  for (const value of values.map(norm).filter(Boolean)) {
    const spot = SPOTS.find(item => item.code.toLowerCase() === value || norm(item.name) === value || item.aliases?.includes(value));
    if (spot) return { code: spot.code, name: spot.name, x: spot.x, y: spot.y };
  }
  return undefined;
}
/** The position's visible label: "CM · Central Midfielder" for a known position; otherwise the text as given (once, when code and name match). */
export function positionText(position: PlayerPosition): string {
  const spot = pitchSpot(position);
  if (spot) return `${spot.code} · ${spot.name}`;
  const code = position.code.trim(), name = position.name.trim();
  return !name || name === code ? code : !code ? name : `${code} · ${name}`;
}

/**
 * A mini landscape pitch (28x20, own goal left, attacking right) with a gold dot where the player plays. Like the flags, this is a brand-like illustration, not a UI icon,
 * so the Phosphor-only icon rule does not apply. Decorative (`aria-hidden`): the position label next to it carries the meaning. No dot for an unknown position.
 */
export function PositionPitch({ position, spot: spotOverride, highlight, className }: { position?: string | PlayerPosition; spot?: Pick<PitchSpot, "x" | "y"> & { code?: string }; highlight?: string; className?: string }) {
  const spot = spotOverride ?? pitchSpot(position);
  return (
    <svg className={cx("ds-position-pitch", className)} width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" focusable="false" data-position={spot?.code}>
      <g fill="none" stroke="currentColor" strokeWidth="1">
        <rect x="0.5" y="0.5" width="27" height="19" rx="1.5" />
        <line x1="14" y1="0.5" x2="14" y2="19.5" />
        <circle cx="14" cy="10" r="3" />
        <rect x="0.5" y="5" width="4.5" height="10" />
        <rect x="23" y="5" width="4.5" height="10" />
      </g>
      {spot && <circle className="ds-position-pitch__dot" cx={spot.x} cy={spot.y} r="2.5" style={highlight ? { fill: highlight } : undefined} />}
    </svg>
  );
}

/**
 * The player's identity (issue #171, owner review): the round avatar on the left; beside it the name on one line,
 * then the eligible-country flags, then the position (the mini pitch and "CM · Central Midfielder") on its own line. The caller puts it in a card.
 * Shared by the player shell (Home and step screens) and My profile, so both show the same thing. `as="h1"` makes the name the page heading.
 */
export function PlayerIdentity({ name, avatar, initials, countries, position, greeting, as: Name = "strong", className }: {
  name: string;
  avatar?: ReactNode;
  initials?: string;
  countries?: readonly PlayerCountry[];
  position?: PlayerPosition;
  greeting?: string;
  as?: "strong" | "h1" | "h2";
  className?: string;
}) {
  const flags = (countries ?? []).map(country => ({ ...country, flag: flagIconCode(country) })).filter(country => country.flag);
  const label = position && (position.code.trim() || position.name.trim()) ? positionText(position) : "";
  const spot = position && pitchSpot(position);
  return (
    <div className={cx("ds-player-id", className)}>
      <span className="ds-player-id__avatar">{avatar ?? <span className="ds-player-id__initials" aria-hidden="true">{initials}</span>}</span>
      <div className="ds-player-id__text">
        <Name className="ds-player-id__name">{name}</Name>
        {greeting && <span className="ds-player-id__greeting">{greeting}</span>}
        {(flags.length > 0 || label) && (
          <div className="ds-player-id__meta">
            {flags.length > 0 && (
              <ul className="ds-player-id__flags" role="list" aria-label="Eligible countries">
                {flags.map(country => <li key={country.flag}><span className={`ds-player-id__flag fi fi-${country.flag}`} role="img" aria-label={country.name} title={country.name} /></li>)}
              </ul>
            )}
            {label && (
              <span className="ds-player-id__position" title={label}>
                {spot && <PositionPitch position={position} />}
                <span className="ds-player-id__label"><span className="sr-only">Position: </span>{spot ? <><span className="ds-player-id__code">{spot.code}</span><span className="ds-player-id__full"> · {spot.name}</span></> : <span className="ds-player-id__code">{label}</span>}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
