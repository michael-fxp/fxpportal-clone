import { normalizePositions, prefillPositions } from "./field-lists";
import { fieldOfRow, fromCopy } from "./ghl-contact";
import type { GhlFieldRow } from "./ghl-contact";
import { levelPositionsOf } from "./level-positions";
import { levelTier } from "./levels";
import type { FitPlayer } from "./opportunities";
import { getPassportRegion } from "./passport-region";
import { playerIssues } from "./player-issues";
import type { Issue } from "./player-issues";
import { FIELD_LABELS, birthDate, customValue, cvLinkIsHttps, matchLabels, shownPositions } from "./players";
import type { FieldKey } from "./players";
import { preferredRegions } from "./player-goals";
import type { Region, RegionMapping } from "./regions";
import { ageOn } from "./registration";

/**
 * Issue #876: how a migrated player (live from GHL, no new-flow registration, so no plan to read) is matched to opportunities. Pure. Home's count, Fits me, the request API, the
 * staff request page and Player Detail's missing fields all read it, so they cannot disagree. Every value comes from one row: the player's own contact (`server/migrated-fit.ts`).
 */
export type MigratedFitRow = { /** `player_contacts.list_json`. */ list_json: string | null; /** `migratedFitSql`: what the fallbacks read. */ fit_json: string | null };
export type MigratedFit = { player: FitPlayer; preferredCountries: string[] };

/** `copyPartSql`: some of GHL's fields and what the contact copy holds for them. */
type CopyPart = { fields?: GhlFieldRow[]; custom?: Record<string, unknown> };
/** The value of one of those fields, by the same steps as Player Detail (`fromCopy`, `matchLabels`, `customValue`): stored under its key or its id, found by its label. */
function copyField(part: CopyPart | null | undefined, key: FieldKey): unknown {
  const fields = (part?.fields ?? []).map(fieldOfRow);
  return customValue(fromCopy({ id: "", custom: part?.custom ?? {} }, fields), matchLabels(fields, { [key]: FIELD_LABELS[key] })[key]);
}
type Answers = { /** The sent answers only. */ position?: unknown; dateOfBirth?: unknown } | null;
type Fallbacks = { dateOfBirth?: string | number | null; copy?: CopyPart | null; submitted?: Answers; draft?: Answers };
type Snapshot = { positions?: unknown; listedPositions?: unknown; passportCountry?: unknown; preferredCountries?: unknown; level?: unknown; dateOfBirth?: unknown };

const parsed = <T extends object>(json: string | null): Partial<T> => { try { const value: unknown = JSON.parse(json ?? "{}"); return value && typeof value === "object" ? value as Partial<T> : {}; } catch { return {}; } };
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** The first source that names a position on the list; with none, the text the Players list shows from GHL. Text of the CV answers that names no position is never answered. */
const positionsFrom = (shown: string[], fallbacks: readonly unknown[]): string[] =>
  [shown, ...fallbacks].map(source => prefillPositions(source).codes).find(codes => codes.length) ?? prefillPositions(shown).unknown;
/** The age from the first date of birth that gives a possible one. */
function ageFromFirst(sources: readonly unknown[], today: string): number | null {
  for (const source of sources) {
    const born = typeof source === "string" || typeof source === "number" ? birthDate(source) : null, age = born ? ageOn(born, today) : undefined;
    if (age !== undefined && age >= 0 && age < 120) return age;
  }
  return null;
}

/**
 * Positions: as the Players list shows them (`shownPositions`: Primary and Secondary Position, else `Position/s`), else the same fields of the contact copy (a snapshot from before
 * #876 has no `Position/s`), else the CV answers the player sent, never a draft. Date of birth: the contact, else the CV answers (sent, then draft). Level and passport: the contact.
 */
export function migratedFit(row: MigratedFitRow, today: string): MigratedFit {
  const snapshot = parsed<Snapshot>(row.list_json), own = levelPositionsOf(snapshot), { dateOfBirth, copy, submitted, draft } = parsed<Fallbacks>(row.fit_json);
  return {
    player: {
      positions: positionsFrom(shownPositions(own), [[copyField(copy, "primaryPosition"), copyField(copy, "secondaryPosition")].flat(), copyField(copy, "positions"), submitted?.position]),
      passport: getPassportRegion(list(snapshot.passportCountry)), tier: levelTier(own.level),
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

/**
 * Owner decision, 29 Dec 2026: an `https://` link in the CV Link field of a migrated player's own GHL contact counts as an approved CV. The link is read, never opened. `json` is
 * `ghlCvFieldsSql`: the contact's fields named like a CV, from which the field is chosen as everywhere else (`copyField`), so a link in any other field never counts.
 */
export const hasGhlCvLink = (json: string | null): boolean => cvLinkIsHttps(copyField(parsed<CopyPart>(json), "cvUrl"));
