import { FIELD_LABELS, PLAYING_LEVEL_FIELD_ID, customValue, customValues, matchLabels, safeUrl, toList } from "./players";
import type { GhlContact, GhlField } from "./players";

/**
 * The football intake field map (plan 0086) as data: three collections of grouped fields, read from the player's GHL contact (the D1 copy, plan 0084, or GHL live).
 * A field is found by its confirmed GHL id first, else by name against the location's field list (`matchLabels`); a field with neither shows "Not recorded".
 * The Application form is staff only: `intakeSections` never builds it for the player audience, so its labels and values never leave the server for a player.
 */
export type IntakeKind = "text" | "date" | "link" | "list" | "file";
type Standard = "firstName" | "lastName" | "phone" | "email" | "dateOfBirth" | "country";
type FieldSpec = {
  label: string;
  /** A standard contact field instead of a custom one. */
  standard?: Standard;
  /** Confirmed GHL custom-field id (docs/1-operations-and-portal-specs/ghl-player-application-form-fields.md). */
  id?: string;
  /** Names wanted, best first; defaults to the label. With `aliases`, every match counts (first non-empty), like Player Detail's own columns. */
  names?: readonly string[];
  aliases?: boolean;
  /** Merge the values of every match (Preferred Countries lives in two GHL fields, as on Player Detail). */
  merge?: boolean;
  kind?: IntakeKind;
};
type Group = { title: string; fields: readonly FieldSpec[] };
export type IntakeCollectionKey = "application" | "cv" | "shortlist";
type Collection = { key: IntakeCollectionKey; title: string; subtitle: string; staffOnly: boolean; groups: readonly Group[] };

/** The GHL file upload field that holds the player's photo (the CV form's image). Issue #675 reads it for the CV Generator link. */
export const CV_IMAGE_LABEL = "CV Image Upload";
const FIRST: FieldSpec = { label: "First Name", standard: "firstName" };
const LAST: FieldSpec = { label: "Last Name", standard: "lastName" };
const PHONE: FieldSpec = { label: "Phone", standard: "phone" };
const EMAIL: FieldSpec = { label: "Email", standard: "email" };
const INSTAGRAM: FieldSpec = { label: "Instagram Handle", id: "rLlV5qRoMkRVYgch85zQ" };
const RESIDENCE: FieldSpec = { label: "Current Country of Residence", id: "S9fh7lrzRjSccpj0lcie" };
const CURRENT_CLUB: FieldSpec = { label: "Current Club", names: FIELD_LABELS.currentClub, aliases: true };
const TRANSFERMARKT: FieldSpec = { label: "Transfermarkt Link", names: FIELD_LABELS.tmUrl, aliases: true, kind: "link" };

export const INTAKE_MAP: readonly Collection[] = [
  {
    key: "application", title: "Application form", subtitle: "49 fields · qualification, routing and commercial context", staffOnly: true,
    groups: [
      { title: "Identity and contact", fields: [FIRST, LAST, PHONE, EMAIL, INSTAGRAM, { label: "Alternative WhatsApp Number", id: "qi1QYbPb6faftRHYwpGR" }, { label: "Original Entered Phone", id: "MhMFywznLFecBXRPQ3u0" }, { label: "Applicant Type" }] },
      { title: "Player profile and motivation", fields: [{ label: "Application Age Band", id: "r7LzbVs34znokmKdXTMj" }, { label: "Application Playing Level", id: "QLlLDsofbMdl5ZRlrfq0" }, { label: "Application Motivation", id: "RrvpmRBl789JnfNwNIU2" }, { label: "Career Bottleneck" }, { label: "Highlights Video Status", id: "c8x6EotTTvp2o0hkosFz" }] },
      { title: "WhatsApp and commitments", fields: [{ label: "WhatsApp Confirmation", id: "WfxDTX8ixBgSuOI7dF9h" }, { label: "WhatsApp 24-Hour Commitment", id: "f3zklM1gq5VtDqEcDgVg" }, { label: "Typed Commitment Confirmation", id: "wViUYSaeGFRAe9n5eBvT" }, { label: "Split Payment Commitment", id: "Cvs250dpObBUIEffnjMr" }] },
      { title: "Mobility and timing", fields: [{ label: "Transfer Timeline", id: "cQfkXWGruHJdEYAIXyQp" }, { label: "Transfer Delay Reason", id: "1nRn8h0LTVQdQj3GlXn9" }, { label: "Passport Countries", id: "QP5lJfuYXgq35z3dVK4a", kind: "list" }, { label: "EU Passport Eligibility", id: "k5JpgsJ4e1C3kU8smduq" }, RESIDENCE, { label: "College Country" }] },
      { title: "Investment and funding", fields: [{ label: "Career Investment Band", id: "45b5SrT1woOeZdNCA7Tv" }, { label: "Application Recent Investment" }, { label: "Application Pathway Investment" }, { label: "Application Past Investment", kind: "list" }, { label: "Total Football Investment" }, { label: "Application Funding" }, { label: "Budget Currency Group", id: "aMEaWCm490idt4yC2KIJ" }, { label: "College Cost Per Year" }] },
      { title: "Sales handoff", fields: [{ label: "Route Destination", id: "jV3Wyp3n4W1wQJ6taIw1" }, { label: "Assigned Closer", id: "crqGQEDZEh0m2jVRzJ14" }, { label: "Application Tags", id: "iXChyHXpdkXiF0OVrxBt" }, { label: "Closer Brief", id: "KaYXhdzOrAGvX6SZ7y6X" }] },
      {
        // The map's image ends at UTM Content (41 fields shown); the last eight are the remaining attribution and submission fields on the location, owner to confirm.
        // Issue #795: "Application Referral Name" (the old typed question) is left out on purpose: the referral link replaced it. Its stored GHL values are kept.
        title: "Attribution and technical context",
        fields: [{ label: "FUTXPERFORM Attribution", id: "M7YgPOwVgotsHiHTPS4i" }, { label: "Browser Timezone" }, { label: "Time Submitted" }, { label: "IP Based Country" }, { label: "WhatsApp Country Code Base" }, { label: "UTM Content" },
          { label: "UTM Source" }, { label: "UTM Medium" }, { label: "UTM Campaign" }, { label: "UTM Term" }, { label: "UTM Date Added", kind: "date" }, { label: "Application Form Date Submitted", kind: "date" }, { label: "Application Gate ID" }, { label: "Contact Consent" }],
      },
    ],
  },
  {
    key: "cv", title: "CV + highlights", subtitle: "29 fields · player evaluation and supporting evidence", staffOnly: false,
    groups: [
      { title: "Identity and eligibility", fields: [FIRST, LAST, PHONE, EMAIL, { label: "Date of birth", standard: "dateOfBirth", kind: "date" }, { label: "Country", standard: "country" }, { label: "Passport" }, INSTAGRAM] },
      {
        title: "Player profile",
        fields: [{ label: "Primary Position", names: FIELD_LABELS.primaryPosition, aliases: true, kind: "list" }, { label: "Secondary Position", names: FIELD_LABELS.secondaryPosition, aliases: true, kind: "list" }, CURRENT_CLUB,
          { label: "Previous Club Name" }, { label: "Previous Country Club" }, { label: "Inclusive Years" }, { label: "Height (cm)" }, { label: "Weight (kg)" }, { label: "Preferred Foot", kind: "list" }],
      },
      { title: "Playing evaluation", fields: [{ label: "How would you describe your playing style?" }, { label: "What are your strongest football qualities?" }, { label: "What role do you normally perform for your team?" }, { label: "How would a coach or teammate describe you?" }, { label: "Is there anything else that should be highlighted?" }] },
      { title: "Evidence and background", fields: [{ label: CV_IMAGE_LABEL, kind: "file" }, { label: "Top 3 Football Achievements" }, { label: "Reference" }, { label: "Media Link", kind: "link" }, { label: "Education" }, { label: "Languages Spoken" }, { label: "Proficiency" }] },
    ],
  },
  {
    key: "shortlist", title: "Shortlist", subtitle: "12 fields · fast transfer-market screening", staffOnly: false,
    groups: [
      { title: "Contact", fields: [FIRST, LAST, EMAIL, PHONE] },
      { title: "Current football situation", fields: [TRANSFERMARKT, RESIDENCE, CURRENT_CLUB, { label: "Contract Expiry Date", kind: "date" }] },
      {
        title: "Mobility and fit",
        fields: [{ label: "Passports Held", names: ["Passports Held", ...FIELD_LABELS.passportCountry], aliases: true, kind: "list" }, { label: "Visas Held" }, { label: "Preferred Countries", names: FIELD_LABELS.preferredCountries, merge: true, kind: "list" }, { label: "Available Date", kind: "date" }],
      },
    ],
  },
];

/** A shown value: text, and a link when it opens something. Null is "Not recorded". Plain data, so it can cross to the client component. */
export type IntakeValue = { text: string; href?: string } | null;
export type IntakeSection = { title: string; rows: { label: string; value: IntakeValue }[] };
export type IntakeCollection = { key: IntakeCollectionKey; title: string; subtitle: string; sections: IntakeSection[] };
export type IntakeAudience = "admin" | "player";

const dayLabel = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" });
/** GHL dates come as epoch milliseconds or ISO text; anything else is shown as given. */
function dateText(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const date = typeof raw === "number" || /^\d{10,}$/.test(text) ? new Date(Number(text)) : /^\d{4}-\d{2}-\d{2}/.test(text) ? new Date(text.length === 10 ? `${text}T00:00:00Z` : text) : null;
  return date && !Number.isNaN(date.getTime()) ? dayLabel(date) : text;
}

/** The last path part of a file link, decoded; a broken `%` escape keeps it as written. */
const fileName = (href: string) => { const last = href.split("/").pop() || "File"; try { return decodeURIComponent(last); } catch { return last; } };

/** A GHL file upload: an object (or list) of entries with a `url` and `meta.originalname`; a bare URL works too. The first file with a safe link. */
function fileValue(value: unknown): IntakeValue {
  const entries = Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value as Record<string, unknown>) : [value];
  for (const entry of entries) {
    if (typeof entry === "string") { const href = safeUrl(entry); if (href) return { text: fileName(href), href }; continue; }
    if (!entry || typeof entry !== "object") continue;
    const file = entry as { url?: unknown; meta?: { originalname?: unknown; name?: unknown }; name?: unknown };
    const href = safeUrl(file.url);
    if (href) return { text: String(file.meta?.originalname ?? file.meta?.name ?? file.name ?? "").trim() || "File", href };
  }
  return null;
}

const plain = (value: unknown) => (Array.isArray(value) ? toList(value).join(", ") : value !== null && typeof value === "object" ? "" : String(value ?? "").trim());

function present(kind: IntakeKind, value: unknown): IntakeValue {
  if (kind === "file") return fileValue(value);
  if (kind === "date") return dateText(value) ? { text: dateText(value) } : null;
  const text = kind === "list" ? toList(value).join(", ") : plain(value);
  return text ? { text } : null;
}

type Resolved = { defs: GhlField[]; kind: IntakeKind };
let cache: { signature: string; resolved: Map<FieldSpec, Resolved> } | undefined;

/** Each map field's GHL fields: the confirmed id, else the best name match (all matches with `aliases` or `merge`). Cached per distinct field list. */
function resolveAll(fields: readonly GhlField[]): Map<FieldSpec, Resolved> {
  const signature = fields.map(entry => `${entry.id}\u0000${entry.fieldKey}\u0000${entry.name}\u0000${entry.dataType}`).join("\u0001");
  if (cache?.signature === signature) return cache.resolved;
  const specs = [...new Set(INTAKE_MAP.flatMap(collection => collection.groups.flatMap(group => group.fields)))].filter(spec => !spec.standard);
  const wanted = Object.fromEntries(specs.filter(spec => !spec.id).map((spec, index) => [String(index), spec.names ?? [spec.label]]));
  const byName = matchLabels(fields, wanted);
  const named = specs.filter(spec => !spec.id);
  const resolved = new Map<FieldSpec, Resolved>();
  for (const spec of specs) {
    const matches = spec.id ? [fields.find(field => field.id === spec.id) ?? { id: spec.id }] : byName[String(named.indexOf(spec))] ?? [];
    const defs = spec.aliases || spec.merge ? matches : matches.slice(0, 1);
    const type = defs[0]?.dataType;
    resolved.set(spec, { defs, kind: spec.kind ?? (type === "DATE" ? "date" : type === "FILE_UPLOAD" ? "file" : "text") });
  }
  cache = { signature, resolved };
  return resolved;
}

function fieldValue(contact: GhlContact, spec: FieldSpec, resolved: Map<FieldSpec, Resolved>): IntakeValue {
  if (spec.standard) return present(spec.kind ?? "text", (contact as Record<string, unknown>)[spec.standard]);
  const { defs, kind } = resolved.get(spec) ?? { defs: [], kind: "text" as const };
  if (!defs.length) return null;
  return present(kind, spec.merge ? customValues(contact, defs) : customValue(contact, defs));
}

/** The collections this audience may see, built from one contact. For a player the Application form is never built (plan 0086 decision 2). */
export function intakeSections(contact: GhlContact, fields: readonly GhlField[], audience: IntakeAudience): IntakeCollection[] {
  const resolved = resolveAll(fields);
  return INTAKE_MAP.filter(collection => audience === "admin" || !collection.staffOnly).map(collection => ({
    key: collection.key, title: collection.title, subtitle: collection.subtitle,
    sections: collection.groups.map(group => ({ title: group.title, rows: group.fields.map(spec => ({ label: spec.label, value: fieldValue(contact, spec, resolved) })) })),
  }));
}

/**
 * Issue #702: the GHL Shortlist answers as GHL holds them, by the map's label ("Contract Expiry Date", "Visas Held"...): the raw value (a date stays epoch milliseconds or ISO text),
 * null when no field matches. The form's prefill and the grandfathering read these; Player Detail shows `intakeSections` instead.
 */
export function shortlistGhlValues(contact: GhlContact, fields: readonly GhlField[]): Record<string, unknown> {
  const resolved = resolveAll(fields), out: Record<string, unknown> = {};
  for (const group of INTAKE_MAP.find(collection => collection.key === "shortlist")?.groups ?? []) for (const spec of group.fields) {
    if (spec.standard) { out[spec.label] = (contact as Record<string, unknown>)[spec.standard] ?? null; continue; }
    const defs = resolved.get(spec)?.defs ?? [];
    out[spec.label] = defs.length ? (spec.merge ? customValues(contact, defs) : customValue(contact, defs)) : null;
  }
  return out;
}

/** Issue #675: the player's photo on the GHL contact, the first safe link of the CV Image Upload field (`personal.photo` of the old GHL workflow's `?cv=` link); null when there is none. */
export function ghlPhotoUrl(contact: GhlContact, fields: readonly GhlField[]): string | null {
  for (const collection of intakeSections(contact, fields, "admin")) for (const section of collection.sections) for (const row of section.rows) if (row.label === CV_IMAGE_LABEL) return row.value?.href ?? null;
  return null;
}

/** For tests and checks only: the map labels that no GHL field resolves to in this field list (shown as "Not recorded"). */
export function unresolvedIntake(fields: readonly GhlField[]): string[] {
  const resolved = resolveAll(fields);
  return [...new Set(INTAKE_MAP.flatMap(collection => collection.groups.flatMap(group => group.fields)).filter(spec => !spec.standard && !resolved.get(spec)?.defs.length).map(spec => spec.label))];
}

/** One custom intake field as the edit modal needs it: where it sits, the GHL fields it reads (best first) and how it shows. Files and standard fields are left out. */
export type IntakeEditSpec = { collection: string; group: string; label: string; defs: GhlField[]; kind: IntakeKind; merge: boolean };
/** Every custom field of the map that resolves to a GHL field, in map order, each GHL field once (the first place it shows wins). */
export function intakeEditSpecs(fields: readonly GhlField[]): IntakeEditSpec[] {
  const resolved = resolveAll(fields), seen = new Set<FieldSpec>(), out: IntakeEditSpec[] = [];
  for (const collection of INTAKE_MAP) for (const group of collection.groups) for (const spec of group.fields) {
    if (spec.standard || seen.has(spec)) continue;
    seen.add(spec);
    const entry = resolved.get(spec);
    if (!entry?.defs.length || entry.kind === "file") continue;
    out.push({ collection: collection.title, group: group.title, label: spec.label, defs: entry.defs, kind: entry.kind, merge: !!spec.merge });
  }
  return out;
}

/** Issue #152, row 7: the GHL "Application Playing Level" id, defined in lib/players.ts since issue #153 (the Players snapshot reads it too). */
export { PLAYING_LEVEL_FIELD_ID };
/** The contact's Application Playing Level as plain text, "" when empty. */
export function playingLevelOf(contact: GhlContact): string {
  return plain(customValue(contact, [{ id: PLAYING_LEVEL_FIELD_ID } as GhlField])).slice(0, 200);
}
