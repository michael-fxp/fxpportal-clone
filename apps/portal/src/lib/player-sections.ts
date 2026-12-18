import { PLAYING_LEVEL_FIELD_ID } from "./players";
import type { FieldKey } from "./players";
import { birthLabel, pathwayLabel, positionLabel } from "./player-detail";
import type { DetailAudience, DetailTab, PlayerDetail } from "./player-detail";
import type { EditKind } from "./player-edit";
import { POSITION_HELP } from "./field-lists";

/** Issue #652: the label of the CV Link field in the registry and the Edit player form; the CV link switch finds the field by it. */
export const CV_LINK_LABEL = "CV Link";

/**
 * Issue #659 (option A): the one registry of the Player detail page's tabs and the fields on them. The page draws its Player Information, Assets and GHL Details rows from it
 * (labels, order, who sees a row, its text), and the Edit player modal takes its tabs and editable fields from it (the tab names and order are `DETAIL_TABS`'). A detail is
 * added here once: its page row and its modal field are the same entry. A row the page draws itself (`text` missing) still has its entry, so it has a place in both.
 */
type Standard = "firstName" | "lastName" | "phone" | "email" | "dateOfBirth";
/** How an edit reaches the contact: a standard field, a custom field matched by its FIELD_LABELS key, a custom field by its GHL id, or the player's partners (D1). */
export type EditBinding = { std: Standard } | { key: FieldKey } | { id: string } | { partners: true };
export type EditOf = { as: EditBinding; label: string; kind: EditKind; merge?: boolean; required?: boolean; help?: string };
export type SectionRow = {
  label: string;
  /** Staff only. */
  admin?: true;
  /** The row's value as text; missing: the page draws the row itself. */
  text?: (detail: PlayerDetail, audience: DetailAudience) => string;
  /** The modal fields that edit this row (Position is two). */
  edit?: readonly EditOf[];
};
export type EditableTab = "overview" | "ghl" | "assets" | "opportunities";
export type PlayerSection = { tab: EditableTab & DetailTab; /** The modal's group heading, and the page's section title. */ group: string; rows: readonly SectionRow[] };

export const PLAYER_SECTIONS: readonly PlayerSection[] = [
  { tab: "overview", group: "Player Information", rows: [
    { label: "Date of Birth", text: (d, audience) => birthLabel(d.player.dateOfBirth, d.player.age, audience === "player") ?? "", edit: [{ as: { std: "dateOfBirth" }, label: "Date of Birth", kind: "date" }] },
    { label: "Position", text: d => d.player.positions.map(positionLabel).join(", "), edit: [
      { as: { key: "primaryPosition" }, label: "Primary Position", kind: "positions", help: POSITION_HELP },
      { as: { key: "secondaryPosition" }, label: "Secondary Position", kind: "positions", help: POSITION_HELP }] },
    { label: "Level", admin: true, text: d => d.player.level ?? "", edit: [{ as: { id: PLAYING_LEVEL_FIELD_ID }, label: "Application Playing Level", kind: "tier", help: "The level opportunity matching uses. It comes before the level on the player's plan." }] },
    { label: "Passport", text: d => d.player.passportRegion, edit: [{ as: { key: "passportCountry" }, label: "Passport Countries", kind: "passports", help: "Sets the passport region (EU or Non-EU) shown in the header." }] },
    { label: "Current Location", text: () => "" },
    { label: "Pathway", text: d => pathwayLabel(d.player.window) },
    { label: "Payment Status" },
    { label: "Balance", admin: true },
    { label: "Next due date", admin: true },
    { label: "Assigned Staff" },
    { label: "Target Markets", text: d => d.player.preferredCountries.join(", "), edit: [{ as: { key: "preferredCountries" }, label: "Target Markets", kind: "list", merge: true }] },
    { label: "Guardian", admin: true },
  ] },
  { tab: "ghl", group: "Shared contact details", rows: [
    { label: "First Name", edit: [{ as: { std: "firstName" }, label: "First Name", kind: "text", required: true }] },
    { label: "Last Name", edit: [{ as: { std: "lastName" }, label: "Last Name", kind: "text" }] },
    { label: "Phone", edit: [{ as: { std: "phone" }, label: "Phone", kind: "phone" }] },
    { label: "Email", edit: [{ as: { std: "email" }, label: "Email", kind: "email", help: "The player signs in with this email. Their Player Portal only opens their record while both match." }] },
    { label: "Instagram Handle", edit: [{ as: { id: "rLlV5qRoMkRVYgch85zQ" }, label: "Instagram Handle", kind: "text" }] },
  ] },
  { tab: "assets", group: "Assets", rows: [
    { label: "CV", edit: [{ as: { key: "cvUrl" }, label: CV_LINK_LABEL, kind: "link", help: "An approved CV in the portal is shown before this link." }] },
    { label: "Highlight video", edit: [{ as: { key: "videoUrl" }, label: "Highlight Video", kind: "link" }] },
    { label: "Transfermarkt", edit: [{ as: { key: "tmUrl" }, label: "Transfermarkt", kind: "link" }] },
  ] },
  { tab: "opportunities", group: "Partner access", rows: [
    { label: "Partners", edit: [{ as: { partners: true }, label: "Partners", kind: "partners" }] },
  ] },
];

/** The registry's section of one page tab. */
export const sectionOf = (tab: EditableTab) => PLAYER_SECTIONS.find(section => section.tab === tab)!;
/** The labels of a tab's rows a given audience sees. */
export const rowLabels = (tab: EditableTab) => sectionOf(tab).rows.map(row => row.label);
