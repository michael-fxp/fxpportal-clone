// Issue #545: the pure helpers only, not the design-system barrel (which would bring every client component into the API routes).
import { findLinks, linkHost } from "@fxp/design-system/links";
import type { PlayerIssues } from "./player-issues";
import { getPassportRegion, parsePassportCountries } from "./passport-region";
import { NO_LEVEL, asTier, levelRange, parseLevelRange, rangeIncludes, rangeLabel } from "./levels";
import type { LevelFilter, LevelRange, LevelTier } from "./levels";
import { firstMeasure } from "./body-measures";
import { ghlBalance } from "./ghl-balance";
import type { GhlBalance } from "./ghl-balance";

/** Pure helpers for the Players page: GHL field matching, tab filters and contact → row mapping. */
export const PLAYER_TABS = ["active", "completed", "paused", "onboarding"] as const;
export type PlayerTab = typeof PLAYER_TABS[number];
export const tabLabels: Record<PlayerTab, string> = { active: "Active Players", completed: "Completed Players", paused: "Paused Players", onboarding: "Onboarding" };

/** A contact custom field of the location. `dataType` is GHL's type (TEXT, DATE, …), kept in `ghl_fields` (plan 0084). */
export type GhlField = { id: string; name?: string; fieldKey?: string; dataType?: string };
export type GhlContact = { id: string; type?: string; dateOfBirth?: string | number | null; tags?: string[]; firstName?: string; lastName?: string; email?: string; phone?: string; contactName?: string; customFields?: { id?: string; value?: unknown }[] };
export type GhlFilter = { field: string; operator: string; value?: string };

/** GHL custom-field labels per column, best match first. Ported from the legacy admin's FIELD_DEFS. */
export const FIELD_LABELS = {
  programStatus: ["Program Status", "Player Status", "Portal Status"],
  passportCountry: ["Passport Country", "Passport Countries", "Passports Held", "Passport Held"],
  primaryPosition: ["Form | Video Highlights Service > Primary Position", "Primary Position"],
  secondaryPosition: ["Form | Video Highlights Service > Secondary Position", "Secondary Position"],
  /** Issue #876: GHL's "Position/s" by its key (`contact.positions`), read when the two above are empty. Not by its name: the last part of "Position/s" is "s", which other names end in too. */
  positions: ["positions"],
  cvUrl: ["Approved CV Link", "Additional Info > CV", "Additional Info > CV Link", "CV Link", "CV", "CV URL"],
  videoUrl: ["Additional Info > Video Highlight", "Additional Info > Video Highlights", "Video Highlight", "Video Highlights", "Video Highlights Link", "Video Link", "Video URL"],
  tmUrl: ["Additional Info > Transfermarkt Link", "Transfermarkt Link", "TM URL", "Transfermarkt URL"],
  partnerAccess: ["Partner Access", "Partner", "Partners"],
  preferredCountries: ["Countries Preferred", "Country Preferences", "Preferred Countries"],
  currentClub: ["Current Club", "Current Team"],
  /** Issue #622: the application's height and weight, read for the Players list only when the player has no CV answer (never written to GHL). */
  height: ["Height (cm)"],
  weight: ["Weight (kg)"],
  paymentPlan: ["Payment Plan"],
  /** Issue #502: a GHL custom field named "Level" (free text), the fallback when the Application Playing Level is empty. */
  levelText: ["Level"],
  /** Issue #501 (epic #500 owner decision 1): the balance. Paid so far reuses GHL's "Total Amount Paid" (`contact.total_amount_paid`); the other two are new FXP fields. */
  totalPrice: ["FXP Total Price"],
  amountPaid: ["Total Amount Paid"],
  nextDueDate: ["FXP Next Due Date"],
  /**
   * Issue #506 (epic #500 owner decision 3): written after a settled, matched Airwallex deposit, with `amountPaid` and `nextDueDate` above. The instalment number goes into
   * the payment note ("Instalment 2 of 3"). No other GHL field is written by a deposit (`GHL_PAYMENT_FIELDS`, src/lib/ghl-payment-write.ts).
   */
  lastPaymentAmount: ["FXP Last Payment Amount"],
  lastPaymentDate: ["FXP Last Payment Date"],
  paymentType: ["FXP Payment Type"],
  paymentNote: ["FXP Payment Note"],
} as const;
export type FieldKey = keyof typeof FIELD_LABELS;
/** Issue #152, row 7: the GHL "Application Playing Level" id (the Application collection). Issue #153: the Players snapshot keeps its tier as `level`. */
export const PLAYING_LEVEL_FIELD_ID = "QLlLDsofbMdl5ZRlrfq0";
export type FieldDefs = Record<FieldKey, GhlField[]>;

const normalize = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const leaf = (label: string) => label.split(/\s*(?:>|::|\/)\s*/).pop() ?? label;

/** Rank of a field against wanted labels: exact, then last segment, then normalised. Lower is better. */
function rank(field: GhlField, wanted: readonly string[]) {
  const sources = [field.name, (field.fieldKey ?? "").replace(/^contact\./, "").replace(/_/g, " ")].filter((x): x is string => !!x);
  const tests = [(a: string, b: string) => a === b, (a: string, b: string) => leaf(a) === leaf(b), (a: string, b: string) => normalize(a) === normalize(b), (a: string, b: string) => normalize(leaf(a)) === normalize(leaf(b))];
  for (let t = 0; t < tests.length; t++) for (let w = 0; w < wanted.length; w++) if (sources.some(source => tests[t](source, wanted[w]))) return t * wanted.length + w;
  return Infinity;
}

/** Custom fields matching each wanted label list, best match first. */
export function matchLabels<K extends string>(fields: readonly GhlField[], labels: Record<K, readonly string[]>): Record<K, GhlField[]> {
  const out = {} as Record<K, GhlField[]>;
  for (const [key, wanted] of Object.entries(labels) as [K, readonly string[]][]) {
    out[key] = fields.map(field => ({ field, score: rank(field, wanted) })).filter(entry => Number.isFinite(entry.score)).sort((a, b) => a.score - b.score).map(entry => entry.field);
  }
  return out;
}

export function matchFieldDefs(fields: readonly GhlField[]): FieldDefs {
  return matchLabels(fields, FIELD_LABELS) as FieldDefs;
}

/** The position codes (issue #277: the list lives in lib/field-lists.ts). */
import { POSITIONS, prefillPositions } from "./field-lists";
export { POSITIONS };

export function customValue(contact: GhlContact, defs: readonly GhlField[]): unknown {
  for (const def of defs) {
    const hit = contact.customFields?.find(entry => entry.id === def.id);
    const value = hit?.value;
    if (Array.isArray(value) ? value.length : String(value ?? "").trim()) return value;
  }
  return "";
}

/** Position options in GHL read like "CB (3/4)"; keep the code. */
const cleanPosition = (value: string) => value.replace(/\s*\([^)]*\)\s*$/, "").trim();
const titleCase = (name: string) => (name === name.toLowerCase() ? name.replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase()) : name);

export const toList = (value: unknown): string[] =>
  (Array.isArray(value) ? value.map(String) : String(value ?? "").split(/[,;|]/)).map(item => item.trim()).filter(Boolean);

/** Only http(s) links are exposed to the browser. */
export function safeUrl(value: unknown): string {
  const text = String(Array.isArray(value) ? value[0] ?? "" : value ?? "").trim();
  try { const url = new URL(text); return url.protocol === "https:" || url.protocol === "http:" ? url.href : ""; } catch { return ""; }
}

/** How a player pays (plan 0071). `custom` only comes from a portal submission; empty means not recorded. */
export type PaymentPlan = "full" | "split" | "custom" | "";

/** The GHL Payment Plan field (multiple options, Full and Split) as a plan; anything else is empty. A contact with both is on `split`, the plan with instalments. */
export function planFromGhl(value: unknown): PaymentPlan {
  const options = toList(value).map(option => option.toLowerCase());
  return options.includes("split") ? "split" : options.includes("full") ? "full" : "";
}

export type Player = {
  /** A GHL contact ID, or for a registration row (`registration`) the submission ID. */
  id: string; name: string;
  /** Empty only on a registration whose program has no window (VSL). */
  window: "Single" | "Double" | ""; passportRegion: string; passportCountry: string[]; positions: string[];
  partners: string[]; cvUrl: string; videoUrl: string; tmUrl: string;
  /** Whole years, or null without a date of birth. */
  age: number | null; preferredCountries: string[]; club: string;
  /**
   * Issue #622: whole centimetres and kilograms, null when unknown. The snapshot keeps GHL's; the list lays the player's CV answers over it (submitted, then draft;
   * `resolveMeasure`). Unset on a registration, which has neither.
   */
  heightCm?: number | null; weightKg?: number | null;
  /** Why the player is paused (Paused tab only, from the portal's own record; empty when paused elsewhere). */
  pauseReason?: string;
  /** From GHL here; `/api/players` lays the portal's own value over it (plan 0071). */
  paymentPlan: PaymentPlan;
  /**
   * Issue #153 (plan 0115 PR B): GHL's primary and secondary positions apart (`positions` stays the two merged, for older readers). Unset when the split is unknown:
   * a snapshot written before PR B (until the next sync or import rewrites it) and a registration. An unknown split shows every chip muted and a main-only position
   * filter matches any of its positions.
   */
  primaryPositions?: string[]; secondaryPositions?: string[];
  /**
   * Issue #876: the positions of GHL's "Position/s" while Primary and Secondary Position name none; unset otherwise. Apart from `positions`, which a new-flow player's match reads
   * before their plan's. The Players list and Player Detail show them as the player's positions, with an unknown split (`withListedPositions`).
   */
  listedPositions?: string[];
  /** The level tier, "" or unset when unknown. The snapshot keeps GHL's Application Playing Level as a tier; the list lays the newest linked plan's playing level over it. */
  level?: LevelTier | "";
  /**
   * Issue #844: the lower end when the level is a range (`level` stays the upper end), unset for a single level. The snapshot keeps the lower end of a GHL text "X to Y"; the
   * list and Player Detail lay the range in use over it (`effectiveRange`). Staff only.
   */
  levelFrom?: LevelTier;
  /** Set by the list for its page only (issue #153 PR B), never stored: the permanent player number (#297), the newest finished video's YouTube link, payment and video. */
  playerNumber?: number | null; youtubeUrl?: string; payment?: PaymentCell; video?: VideoState;
  /** Issue #822: when the player said they have too few clips to send, while they have no video. */
  tooFewClipsAt?: string;
  /** Set on an Onboarding row that is a saved registration not approved yet (not a GHL contact): its status and when it was saved. */
  registration?: { status: RegistrationStatus; submittedAt: string };
  /** A contact row's D1 status (issue #153): the row's actions, its pause reason and the Status column follow it on every tab, All included. Unset on a registration. */
  status?: PlayerTab;
  /** Issue #356: the row's issues and critical items (`playerIssues`), set by the list for every row of the filtered set. Unset when a lookup failed. */
  issues?: PlayerIssues;
  /** Issue #356: the player's manager (an admin or staff account), null for none. Unset on a registration (no manager before approval). */
  manager?: PlayerManager | null;
  /** Issue #501: the balance from GHL's three fields (`lib/ghl-balance.ts`), kept in the snapshot. Unset on a registration and on a snapshot written before #501. */
  balance?: GhlBalance;
  /** Issue #532: the "VSL only" mark (`player_contacts.vsl_only`), an Onboarding player imported from a "VSL only" row. Unset on a registration. */
  vslOnly?: boolean;
};
/** Issue #356: a manager as the list shows it. */
export type PlayerManager = { id: string; name: string };

/** Issue #153 PR B: the plan the Payment column shows. Flow 2 reads it from `payment_plans` ("Full (card)": a split paid by one card payment); flow 1 and GHL give Full, Split or Custom. */
export type PaymentPlanLabel = "Full" | "Split" | "Custom" | "Full (card)" | "";
/** The payment state per the issue's "Payment state rules"; "No schedule" when the contact has no linked submission. */
export const PAYMENT_STATES = ["Paid in full", "Overdue", "Payment recorded", "No payment", "No schedule"] as const;
export type PaymentState = typeof PAYMENT_STATES[number];
/** `state` is unset when the lookup failed: the plan then comes from GHL and the state is hidden. */
export type PaymentCell = { plan: PaymentPlanLabel; state?: PaymentState };
/** Issue #153 PR B: the newest `player_videos` row (done = OK, files_missing = Broken, any other = In progress), else Link only (a GHL video link) or None. */
export const VIDEO_STATES = ["OK", "In progress", "Broken", "Link only", "None"] as const;
export type VideoState = typeof VIDEO_STATES[number];

/**
 * The registration statuses listed in the Onboarding tab, before the player is approved and becomes a GHL contact: flow 1 (awaiting payment, pending review,
 * changes requested), then the flow 2 statuses of plan 0108 (issue #153). Also the order of registrations in a Status sort.
 */
export const REGISTRATION_STATUSES = ["awaiting_payment", "proof_uploaded", "card_requested", "card_link_sent", "funds_received", "pending_review", "changes_requested"] as const;
export type RegistrationStatus = typeof REGISTRATION_STATUSES[number];

/** A saved registration as an Onboarding row: the name, window and plan from its answers; the GHL-only columns stay empty. */
export function registrationRow(input: { id: string; status: RegistrationStatus; submittedAt: string; answers: { firstName: string; lastName: string; playerEmail: string; program: string; paymentPlan: string } }): Player {
  const { answers } = input;
  const name = titleCase(`${answers.firstName} ${answers.lastName}`.trim()) || answers.playerEmail.trim() || "Unnamed player";
  const window = answers.program === "Double Window" ? "Double" : answers.program === "Single Window" ? "Single" : "";
  const paymentPlan: PaymentPlan = answers.paymentPlan === "full" || answers.paymentPlan === "split" || answers.paymentPlan === "custom" ? answers.paymentPlan : "";
  return {
    id: input.id, name, window, passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "",
    age: null, preferredCountries: [], club: "", paymentPlan, registration: { status: input.status, submittedAt: input.submittedAt },
  };
}

/** Merge every non-empty value of all matching fields (GHL keeps preferred countries in two fields). */
export function customValues(contact: GhlContact, defs: readonly GhlField[]): string[] {
  return [...new Set(defs.flatMap(def => {
    const value = contact.customFields?.find(entry => entry.id === def.id)?.value;
    return Array.isArray(value) ? value.map(String) : String(value ?? "").split(/[,;|\n]+/);
  }).map(item => item.trim()).filter(Boolean))];
}

/** Whole years on `now` (UTC). GHL sends the date of birth as epoch milliseconds; ISO strings are accepted too. Null for missing or invalid dates. */
export function ageFrom(dob: string | number | null | undefined, now = new Date()): number | null {
  let born: Date;
  if (typeof dob === "number") born = new Date(dob);
  else if (typeof dob === "string" && /^\d{4}-\d{2}-\d{2}/.test(dob)) born = new Date(`${dob.slice(0, 10)}T00:00:00Z`);
  else return null;
  if (Number.isNaN(born.getTime())) return null;
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

/** "Current Club" is free text: blank or placeholders such as N/A, none, no club or free agent mean no club. */
export const isFreeAgent = (club: string) => !club.trim() || /^(n\/?a|none|nil|no|-|—)$/i.test(club.trim()) || /free\s*agent|unattached|no\s*(one|club|team)|without\s*club/i.test(club);

/** A field's value as typed: text trimmed, a list joined by spaces, anything else empty. */
const typedText = (value: unknown) => (Array.isArray(value) ? value.map(String).join(" ") : typeof value === "string" || typeof value === "number" ? String(value) : "").trim();

type Found = { href: string; host: string; label: string; /** The link as typed. */ typed: string };
/**
 * A field's safe links: each link `findLinks` finds in the text as typed. Never the whole value read as one URL, which would swallow words and other links after a
 * leading `https://` (QA G1) or join "a,https://b" (QA G2).
 */
const linksIn = (value: unknown): Found[] => findLinks(typedText(value)).map(link => ({ href: link.href, host: link.host, label: linkHost(link.host).label, typed: link.text }));
const onHost = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const VIDEO_LABELS = new Set(["YouTube", "Google Drive", "Veo", "Wyscout"]);
const DOCUMENT = /\.(pdf|docx?|odt|rtf)(?:[?#]|$)/i;
/**
 * Issue #542 (QA F2): the one link of a field for the Players list, chosen by host from the text as typed. Transfermarkt: a Transfermarkt link or none, so the TM
 * filter, Open TM and Copy TM never use another site. Video: YouTube, Google Drive, Veo, Wyscout or Vimeo first. CV: Google Drive, Google Docs, Dropbox, OneDrive or a
 * document file first. Video and CV fall back to the first link.
 */
const LINK_PICK = {
  tm: (links: Found[]) => links.find(link => link.label === "Transfermarkt"),
  video: (links: Found[]) => links.find(link => VIDEO_LABELS.has(link.label) || onHost(link.host, "vimeo.com")) ?? links[0],
  cv: (links: Found[]) => links.find(link => link.label === "Google Drive" || ["docs.google.com", "dropbox.com", "onedrive.live.com", "1drv.ms", "sharepoint.com"].some(domain => onHost(link.host, domain)) || DOCUMENT.test(new URL(link.href).pathname)) ?? links[0],
} satisfies Record<string, (links: Found[]) => Found | undefined>;
const pickLink = (kind: keyof typeof LINK_PICK, value: unknown) => LINK_PICK[kind](linksIn(value))?.href ?? "";
/** Issue #876: whether the CV link the portal shows from this CV Link field was typed with `https://` (`cvUrl` has `https://` added to a bare domain, so it cannot tell). */
export const cvLinkIsHttps = (value: unknown) => /^https:\/\//i.test(LINK_PICK.cv(linksIn(value))?.typed ?? "");
/** Whether a position text names a position on the list. */
const namesPosition = (positions: readonly string[]) => prefillPositions(positions).codes.length > 0;

export function mapPlayer(contact: GhlContact, defs: FieldDefs): Player {
  const text = (key: FieldKey) => toList(customValue(contact, defs[key]));
  const primaryPositions = [...new Set(text("primaryPosition").map(cleanPosition).filter(Boolean))];
  const secondaryPositions = [...new Set(text("secondaryPosition").map(cleanPosition).filter(code => code && !primaryPositions.includes(code)))];
  const positions = [...primaryPositions, ...secondaryPositions];
  const typed = namesPosition(positions) ? null : prefillPositions(customValue(contact, defs.positions ?? [])), listedPositions = typed ? [...typed.codes, ...typed.unknown] : [];
  const level = customValue(contact, [{ id: PLAYING_LEVEL_FIELD_ID }]);
  const countries = parsePassportCountries(customValue(contact, defs.passportCountry));
  const name = titleCase((contact.contactName || `${contact.firstName ?? ""} ${contact.lastName ?? ""}`).trim()) || "Unnamed player";
  return {
    id: contact.id, name,
    // Window has no GHL field; it lives in the legacy overlay until phase 2.
    window: "Single",
    passportRegion: getPassportRegion(countries), passportCountry: countries, positions, primaryPositions, secondaryPositions, ...(listedPositions.length ? { listedPositions } : {}),
    // Issue #502: the Application Playing Level's tier, else the tier GHL's free-text "Level" names; "" when neither names one. Issue #844: a text "X to Y" is a range.
    ...ghlLevel(Array.isArray(level) ? level.map(String).join(" ") : String(level ?? ""), toList(customValue(contact, defs.levelText ?? [])).join(" ")),
    partners: text("partnerAccess"), paymentPlan: planFromGhl(customValue(contact, defs.paymentPlan)),
    age: ageFrom(contact.dateOfBirth), preferredCountries: customValues(contact, defs.preferredCountries), club: toList(customValue(contact, defs.currentClub)).join(", "),
    cvUrl: pickLink("cv", customValue(contact, defs.cvUrl)), videoUrl: pickLink("video", customValue(contact, defs.videoUrl)), tmUrl: pickLink("tm", customValue(contact, defs.tmUrl)),
    balance: balanceOf(contact, defs),
    heightCm: firstMeasure("height", [customValue(contact, defs.height)]), weightKg: firstMeasure("weight", [customValue(contact, defs.weight)]),
  };
}

/** Issue #876: THE positions of a snapshot, for staff and for matching a migrated player: Primary and Secondary Position, else the positions "Position/s" names where those name none. Its other text (issue #876: it can hold a date of birth) is never shown as a position. */
export function shownPositions({ positions, listedPositions = [] }: { positions: string[]; listedPositions?: string[] }): string[] {
  const listed: string[] = namesPosition(positions) ? [] : prefillPositions(listedPositions).codes;
  return listed.length ? listed : positions;
}
/** The player as staff see them (`shownPositions`); positions from "Position/s" have an unknown split. Matching a player who has a plan leaves them out. */
export function withListedPositions<T extends Pick<Player, "positions" | "primaryPositions" | "secondaryPositions" | "listedPositions">>(player: T): T {
  const positions = shownPositions(player), rest = { ...player, positions };
  delete rest.listedPositions;
  if (positions !== player.positions) { delete rest.primaryPositions; delete rest.secondaryPositions; }
  return rest;
}

/** The level fields of the first GHL text that names a tier: a range "X to Y" (issue #844 decision 9) as its upper end and lower end, else one tier as today. */
function ghlLevel(...texts: string[]): Pick<Player, "level" | "levelFrom"> {
  for (const text of texts) {
    const range = parseLevelRange(text), tier = range?.to ?? asTier(text);
    if (tier) return levelFields(range ?? { from: tier, to: tier });
  }
  return { level: "" };
}

/** Issue #844: the player's level as a range (a single level is from and to the same tier), null with no level. */
export const playerRange = (player: Pick<Player, "level" | "levelFrom">): LevelRange | null => levelRange(player.levelFrom ?? player.level, player.level) ?? levelRange(player.level, player.level);
/** `range` as level fields: the upper end in `level`, the lower end in `levelFrom` only for a real range. */
export const levelFields = (range: LevelRange | null): Pick<Player, "level" | "levelFrom"> => ({ level: range?.to ?? "", ...(range && range.from !== range.to ? { levelFrom: range.from } : {}) });
/** The player with `range` as its level. */
export function withLevel<T extends Pick<Player, "level" | "levelFrom">>(player: T, range: LevelRange | null): T {
  const rest = { ...player };
  delete rest.levelFrom;
  return { ...rest, ...levelFields(range) };
}
/** The level as staff read it: "Entry Semi Pro to Semi Pro", one name, or "" with none. */
export const levelLabel = (player: Pick<Player, "level" | "levelFrom">): string => { const range = playerRange(player); return range ? rangeLabel(range) : ""; };

/** Issue #501: the contact's balance fields, parsed. A value that does not parse counts as empty and is logged by event name only (build-note decision 4). */
function balanceOf(contact: GhlContact, defs: FieldDefs): GhlBalance {
  const { invalid, ...balance } = ghlBalance({ total: customValue(contact, defs.totalPrice ?? []), paid: customValue(contact, defs.amountPaid ?? []), due: customValue(contact, defs.nextDueDate ?? []) });
  for (const field of invalid) console.error(JSON.stringify({ event: `ghl_balance_${field}_unparseable` }));
  return balance;
}

/** Date of birth as YYYY-MM-DD (UTC), or null for a missing or invalid date. Same inputs as `ageFrom`. */
export function birthDate(dob: string | number | null | undefined): string | null {
  let born: Date;
  if (typeof dob === "number") born = new Date(dob);
  else if (typeof dob === "string" && /^\d{4}-\d{2}-\d{2}/.test(dob)) born = new Date(`${dob.slice(0, 10)}T00:00:00Z`);
  else return null;
  return Number.isNaN(born.getTime()) ? null : born.toISOString().slice(0, 10);
}

/** Issue #526: Program Status values that mean Paused, compared trimmed and without case. */
const PAUSED_VALUES = new Set(["pause", "paused"]);
const folded = (value: string) => value.trim().toLowerCase();

/**
 * "The GHL rule" (plan 0083; issue #526): which Players list GHL's tags and Program Status would put the contact in, null when none. THE rule for the seed preview and the
 * sync. Values are trimmed and compared without case; Program Status "Pause" and "Paused" both mean Paused. Checked in this order, the first match wins:
 * tag program_completed → Completed; Program Status Pause/Paused → Paused; no pro_pathway tag → none; shortlist_completed → Active (decision 1: whatever the Program Status);
 * Program Status empty → Onboarding; any other Program Status (for example Extended) → none.
 * Since plan 0083 D1 holds each player's status; this rule only proposes the status of a contact an import or the sync adds. Never shown as a player's status.
 */
export function playerList(tags: readonly string[], programStatus: string): PlayerTab | null {
  const has = new Set(tags.map(folded)), status = folded(programStatus);
  if (has.has("program_completed")) return "completed";
  if (PAUSED_VALUES.has(status)) return "paused";
  if (!has.has("pro_pathway")) return null;
  if (has.has("shortlist_completed")) return "active";
  return status ? null : "onboarding";
}

/**
 * One player for the Player Detail page (plan 0068): the table row plus date of birth, email, phone, Program Status and the list the player is in.
 * `list` is the player's status in D1 (plan 0083), null without a `player_contacts` row (not in a list); it never comes from GHL.
 */
export type PlayerDetailFields = Player & { dateOfBirth: string | null; email: string; phone: string; programStatus: string; list: PlayerTab | null;
  /** Issue #542: the CV, highlight video and Transfermarkt fields as typed (`cvUrl`, `videoUrl` and `tmUrl` keep one safe link), for `LinkText` on player details. */
  assetText?: { cv: string; video: string; tm: string } };
/** What GHL gives for Player Detail: everything but `list`, which only D1 sets (plan 0083 PR B step 4). */
export type GhlPlayerDetail = Omit<PlayerDetailFields, "list">;

export function mapPlayerDetail(contact: GhlContact, defs: FieldDefs): GhlPlayerDetail {
  return {
    ...mapPlayer(contact, defs), dateOfBirth: birthDate(contact.dateOfBirth), email: (contact.email ?? "").trim(), phone: (contact.phone ?? "").trim(),
    programStatus: String(customValue(contact, defs.programStatus) ?? "").trim(),
    assetText: { cv: typedText(customValue(contact, defs.cvUrl)), video: typedText(customValue(contact, defs.videoUrl)), tm: typedText(customValue(contact, defs.tmUrl)) },
  };
}

/** Advanced filters, applied in memory over the tab's players (their `list_json` snapshots, plan 0083). Lists match any entry. */
export type AdvancedFilters = {
  countries?: string[]; partners?: string[]; preferred?: string[]; positions?: string[];
  /** With `positions`: match secondary positions too. Without it a position matches the main positions only, except on a row whose split is unknown (any position). */
  secondary?: boolean;
  /** One level tier (a row with no level is left out), or "none" for the rows with no level (issue #764). */
  level?: Exclude<LevelFilter, "">;
  ageMin?: number; ageMax?: number;
  /** Issue #622: inclusive ranges in cm and kg. A row with no value (and every registration) is left out while one is set, as with age. */
  heightMin?: number; heightMax?: number; weightMin?: number; weightMax?: number;
  /** Has a Transfermarkt link. */
  tm?: boolean;
  /** Signed = has a real current club; free agent = blank or a placeholder (see `isFreeAgent`). */
  club?: "signed" | "free_agent";
  status?: "EU" | "Non-EU";
};

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const anyMatch = (wanted: readonly string[], have: readonly string[], loose: boolean) =>
  wanted.some(item => have.some(entry => (loose ? fold(entry).includes(fold(item)) : fold(entry) === fold(item))));
/** Issue #140: a partner name matches as written, ignoring only case and outer spaces, so "Club A, Ltd" never matches "Club A Ltd" (partner names are unique without case). */
const sameName = (value: string) => value.trim().toLowerCase();
const anyPartner = (wanted: readonly string[], have: readonly string[]) => wanted.some(item => have.some(entry => sameName(entry) === sameName(item)));

export function hasAdvanced(filters: AdvancedFilters) {
  return !!(filters.countries?.length || filters.partners?.length || filters.preferred?.length || filters.positions?.length || filters.level || filters.ageMin !== undefined || filters.ageMax !== undefined || filters.heightMin !== undefined || filters.heightMax !== undefined || filters.weightMin !== undefined || filters.weightMax !== undefined || filters.tm !== undefined || filters.club || filters.status);
}

/** Issue #622: true with no limit set; with one, only a known value inside it (inclusive). */
const withinRange = (value: number | null | undefined, min: number | undefined, max: number | undefined) =>
  (min === undefined && max === undefined) || (typeof value === "number" && value >= (min ?? 0) && value <= (max ?? Infinity));

/**
 * Whether the player passes every filter. Issue #153: a registration has no passport, positions, age, club or TM link yet. Those are unknown, not empty,
 * so any filter on them leaves it out, Free agent and No TM link included (a blank club on a contact still counts as a free agent). A flow 2 registration can have a
 * level (its plan's playing level). Positions match the main positions only unless `secondary` is set or the row's split is unknown (PR B).
 */
export function matchesAdvanced(player: Player, filters: AdvancedFilters): boolean {
  if (player.registration && (filters.tm !== undefined || filters.club)) return false;
  if (filters.countries?.length && !anyMatch(filters.countries, player.passportCountry, true)) return false;
  if (filters.partners?.length && !anyPartner(filters.partners, player.partners)) return false;
  if (filters.preferred?.length && !anyMatch(filters.preferred, player.preferredCountries, true)) return false;
  if (filters.positions?.length && !anyMatch(filters.positions, filters.secondary || !player.primaryPositions ? player.positions : player.primaryPositions, false)) return false;
  // Issue #844 decision 6: a level finds every player whose range includes it.
  if (filters.level) { const range = playerRange(player); if (filters.level === NO_LEVEL ? range : !range || !rangeIncludes(range, filters.level)) return false; }
  if (filters.ageMin !== undefined || filters.ageMax !== undefined) {
    if (player.age === null || player.age < (filters.ageMin ?? 0) || player.age > (filters.ageMax ?? 120)) return false;
  }
  if (!withinRange(player.heightCm, filters.heightMin, filters.heightMax) || !withinRange(player.weightKg, filters.weightMin, filters.weightMax)) return false;
  if (filters.tm !== undefined && !!player.tmUrl !== filters.tm) return false;
  if (filters.club === "signed" && isFreeAgent(player.club)) return false;
  if (filters.club === "free_agent" && !isFreeAgent(player.club)) return false;
  if (filters.status && player.passportRegion !== filters.status) return false;
  return true;
}

export type PlayerFacets = { countries: string[]; partners: string[]; preferred: string[] };

/** Suggestions for the filter inputs: the distinct values across the given players, most common first, at most 200 each. */
export function facetsOf(players: readonly Pick<Player, "passportCountry" | "partners" | "preferredCountries">[]): PlayerFacets {
  const top = (lists: string[][]) => {
    const counts = new Map<string, number>();
    for (const value of lists.flat()) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value).slice(0, 200);
  };
  return { countries: top(players.map(p => p.passportCountry)), partners: top(players.map(p => p.partners)), preferred: top(players.map(p => p.preferredCountries)) };
}

/** Text copied by the Profile button: the name, then CV, video and Transfermarkt links ("n/a" when missing). */
export function profileText(player: Pick<Player, "name" | "cvUrl" | "videoUrl" | "tmUrl">) {
  return [player.name, `- CV - ${player.cvUrl || "n/a"}`, `- Video - ${player.videoUrl || "n/a"}`, `- TM - ${player.tmUrl || "n/a"}`].join("\n");
}

export const WORKFLOW_ACTIONS = ["activate", "complete", "pause", "unpause", "renew"] as const;
export type WorkflowAction = typeof WORKFLOW_ACTIONS[number];
export const PAUSE_REASON_MAX = 1000;

/**
 * The status actions on D1 (plan 0083 decision 7): the statuses each one starts from, the one it ends in, and what a player in another status is told (409).
 * Issue #502 (epic #500, owner decision 2): the contact sync also copies a status that changed in GHL since the last sync (`ghlStatusStatements` in server/player-workflow.ts).
 * Activate replaces GHL's shortlist_completed tag as the way from Onboarding into Active. No action leads back to Onboarding.
 */
export const WORKFLOW_RULES: Record<WorkflowAction, { from: readonly PlayerTab[]; to: PlayerTab; refused: string }> = {
  activate: { from: ["onboarding"], to: "active", refused: "Only a player in Onboarding can be activated." },
  complete: { from: ["active", "paused"], to: "completed", refused: "Only an active or paused player can be marked complete." },
  pause: { from: ["active"], to: "paused", refused: "Only an active player can be paused." },
  unpause: { from: ["paused"], to: "active", refused: "This player is not paused." },
  renew: { from: ["completed"], to: "active", refused: "This player is not completed." },
};

export type WorkflowPlan = { error: string; to?: undefined } | { error?: undefined; to: PlayerTab };

/** The status the action moves a player in `status` to, or why it cannot run (HTTP 409). Pure: the server re-checks it in SQL with the from-status guard. */
export function planWorkflow(action: WorkflowAction, status: PlayerTab): WorkflowPlan {
  const rule = WORKFLOW_RULES[action];
  return rule.from.includes(status) ? { to: rule.to } : { error: rule.refused };
}
