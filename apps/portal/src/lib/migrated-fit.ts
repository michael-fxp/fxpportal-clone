import { normalizePositions, prefillPositions } from "./field-lists";
import { levelTier } from "./levels";
import type { FitPlayer } from "./opportunities";
import { getPassportRegion } from "./passport-region";
import { playerIssues } from "./player-issues";
import type { Issue } from "./player-issues";
import { birthDate } from "./players";
import { preferredRegions } from "./player-goals";
import type { Region, RegionMapping } from "./regions";
import { ageOn } from "./registration";

/**
 * Issue #876: how a migrated player (live from GHL, no new-flow registration, so no plan to read) is matched to opportunities. Pure. Home's count, Fits me, the request API, the
 * staff request page and Player Detail's missing fields all read it, so they cannot disagree. Every value comes from one row: the player's own contact (`server/migrated-fit.ts`).
 */
export type MigratedFitRow = { /** `player_contacts.list_json`. */ list_json: string | null; /** `migratedFitSql`: what the fallbacks read. */ fit_json: string | null };
export type MigratedFit = { player: FitPlayer; preferredCountries: string[] };

type Answers = { position?: unknown; dateOfBirth?: unknown } | null;
type Fallbacks = { dateOfBirth?: string | number | null; primary?: unknown; secondary?: unknown; listed?: unknown; submitted?: Answers; draft?: Answers };
type Snapshot = { positions?: unknown; passportCountry?: unknown; preferredCountries?: unknown; level?: unknown; dateOfBirth?: unknown };

const parsed = <T extends object>(json: string | null): Partial<T> => { try { const value: unknown = JSON.parse(json ?? "{}"); return value && typeof value === "object" ? value as Partial<T> : {}; } catch { return {}; } };
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** The first source that names a position on the list; with none, the first text as typed, so staff see what is there. */
function positionsFrom(sources: readonly unknown[]): string[] {
  const read = sources.map(prefillPositions);
  return read.find(found => found.codes.length)?.codes ?? read.find(found => found.unknown.length)?.unknown ?? [];
}
/** The age from the first date of birth that gives a possible one. */
function ageFromFirst(sources: readonly unknown[], today: string): number | null {
  for (const source of sources) {
    const born = typeof source === "string" || typeof source === "number" ? birthDate(source) : null, age = born ? ageOn(born, today) : undefined;
    if (age !== undefined && age >= 0 && age < 120) return age;
  }
  return null;
}

/** Positions: Primary and Secondary Position, else `Position/s`, else the CV answers (sent, then draft). Date of birth: the contact, else the CV answers. Level and passport: the contact. */
export function migratedFit(row: MigratedFitRow, today: string): MigratedFit {
  const snapshot = parsed<Snapshot>(row.list_json), { dateOfBirth, primary, secondary, listed, submitted, draft } = parsed<Fallbacks>(row.fit_json);
  return {
    player: {
      positions: positionsFrom([snapshot.positions, [primary, secondary].flat(), listed, submitted?.position, draft?.position]),
      passport: getPassportRegion(list(snapshot.passportCountry)), tier: levelTier(typeof snapshot.level === "string" ? snapshot.level : null),
      age: ageFromFirst([dateOfBirth, snapshot.dateOfBirth, submitted?.dateOfBirth, draft?.dateOfBirth], today),
    },
    preferredCountries: list(snapshot.preferredCountries),
  };
}

/** The target regions of a migrated player: the ones GHL's preferred countries name (there is no plan with saved goals). */
export const migratedRegions = (fit: MigratedFit, mapping: RegionMapping): Region[] => preferredRegions(fit.preferredCountries, mapping);

/** What matching has no value for (passport, position, date of birth, level), in the words of the Players list's issues, each with the link where staff set it. */
export const matchGaps = (contactId: string, { player }: MigratedFit): Issue[] =>
  playerIssues({ player: { id: contactId, passportRegion: player.passport ?? "", positions: normalizePositions(player.positions).codes, age: player.age, level: player.tier ?? "" } }).issues;
