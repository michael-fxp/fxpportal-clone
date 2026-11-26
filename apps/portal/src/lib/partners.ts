import { z } from "zod";

/**
 * Issue #140: partners and their players, in D1 (migration 0071). Admins manage the list (add, rename, archive) and assign several partners to a player.
 * Shared by the server, the Partners page, the Players table cell and Player Detail.
 */
export type Partner = { id: string; name: string; archived: boolean; players: number; accountId: string | null; updatedAt: string };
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
