import { z } from "zod";
import { COUNTRIES } from "./payment-plan";

/**
 * Issue #140: partners and their players, in D1 (migration 0071). Admins manage the list (add, rename, archive) and assign several partners to a player.
 * Shared by the server, the Partners page, the Players table cell and Player Detail.
 */
/** A partner's portal login (issue #268): its status and email, shown to admins on /partners only. */
export type PartnerLogin = { status: "invited" | "active" | "disabled"; email: string; name: string };
export type Partner = { id: string; name: string; archived: boolean; players: number; accountId: string | null; updatedAt: string; countries: string[]; login: PartnerLogin | null };
/** A partner on a player: id and name (an archived partner stays on the players that have it). */
export type PartnerRef = { id: string; name: string; archived: boolean };
export type PartnerImportState = { importedAt: string; importedBy: string; partnersAdded: number; linksAdded: number } | null;
export type PartnerImportReport = { partnersAdded: number; linksAdded: number; partnersSeen: number; unlinked: number; skipped: number };

/** The limits of the issue: at most 30 partners on a player, a name of 1 to 80 characters (the Players filter's limit). */
export const PARTNER_NAME_MAX = 80;
export const PLAYER_PARTNERS_MAX = 30;

const name = z.string().trim().min(1, "Enter the partner's name.").max(PARTNER_NAME_MAX, `Use at most ${PARTNER_NAME_MAX} characters.`);
export const partnerCreateSchema = z.object({ name }).strict();
/** A rename or an archive change, or both. */
export const partnerUpdateSchema = z.object({ name: name.optional(), archived: z.boolean().optional() }).strict()
  .refine(value => value.name !== undefined || value.archived !== undefined, "Nothing to change.");
const ID = z.string().regex(/^[A-Za-z0-9-]{1,64}$/, "Unknown partner.");
/** A player's whole partner list (the save replaces it). Duplicates are refused, so the count is exact. */
export const playerPartnersSchema = z.object({
  partnerIds: z.array(ID).max(PLAYER_PARTNERS_MAX, `A player can have at most ${PLAYER_PARTNERS_MAX} partners.`)
    .refine(ids => new Set(ids).size === ids.length, "A partner is listed twice."),
}).strict();

/** The options of a player's partner picker: active partners, plus the archived ones the player already has (so they are not lost by mistake). Sorted by name. */
export function partnerOptions(partners: readonly Pick<Partner, "id" | "name" | "archived">[], current: readonly string[]) {
  return partners.filter(partner => !partner.archived || current.includes(partner.id))
    .map(partner => ({ value: partner.id, label: partner.archived ? `${partner.name} (archived)` : partner.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** What changed between two id lists, for the audit row. */
export function partnerDiff(before: readonly string[], after: readonly string[]) {
  return { added: after.filter(id => !before.includes(id)), removed: before.filter(id => !after.includes(id)) };
}

/** Issue #268: the login an admin makes for a partner on /partners. */
export const PARTNER_LOGIN_NAME_MAX = 120;
export const partnerLoginSchema = z.object({
  name: z.string().trim().min(1, "Enter the person's name.").max(PARTNER_LOGIN_NAME_MAX, `Use at most ${PARTNER_LOGIN_NAME_MAX} characters.`),
  email: z.string().trim().toLowerCase().max(254, "Enter a valid email address.").email("Enter a valid email address."),
}).strict();

/** Issue #268: the countries a partner covers (migration 0080). ISO 3166-1 alpha-2 codes from the portal's country list, upper case, at most 60, no duplicates. */
export const PARTNER_COUNTRIES_MAX = 60;
const COUNTRY_CODES = new Set(COUNTRIES.map(country => country.value));
export const partnerCountriesSchema = z.object({
  countries: z.array(z.string().trim().toUpperCase().refine(code => COUNTRY_CODES.has(code), "Choose countries from the list."))
    .max(PARTNER_COUNTRIES_MAX, `Choose at most ${PARTNER_COUNTRIES_MAX} countries.`)
    .refine(codes => new Set(codes).size === codes.length, "A country is listed twice."),
}).strict();

/**
 * Issue #398: one status per partner row on /partners, from the partner and its login, in this order: Archived, Disabled, Active, Invited, No login.
 * `none` is a partner with no login. The labels and the Users table's status tones (`ds-table-status`) go with it.
 */
export type PartnerRowStatus = "archived" | "disabled" | "active" | "invited" | "none";
export const PARTNER_ROW_STATUSES: readonly PartnerRowStatus[] = ["active", "invited", "none", "disabled", "archived"];
export const PARTNER_STATUS_LABELS: Record<PartnerRowStatus, string> = { archived: "Archived", disabled: "Disabled", active: "Active", invited: "Invited", none: "No login" };
export function partnerRowStatus(partner: Pick<Partner, "archived" | "login">): PartnerRowStatus {
  if (partner.archived) return "archived";
  if (!partner.login) return "none";
  return partner.login.status;
}

/** Issue #398: the /partners search and filters. `q` matches the partner name, the login name and the login email (ignoring case); `country` a code the partner lists. */
export function filterPartners<T extends Pick<Partner, "name" | "archived" | "login" | "countries">>(rows: readonly T[], { q = "", status = "", country = "" }: { q?: string; status?: string; country?: string }): T[] {
  const needle = q.trim().toLowerCase();
  return rows.filter(row => (!needle || [row.name, row.login?.name ?? "", row.login?.email ?? ""].some(value => value.toLowerCase().includes(needle)))
    && (!status || partnerRowStatus(row) === status)
    && (!country || row.countries.includes(country)));
}
