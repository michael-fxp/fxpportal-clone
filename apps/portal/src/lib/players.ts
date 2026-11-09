import { getPassportRegion, parsePassportCountries } from "./passport-region";

/** Pure helpers for the Players page: GHL field matching, tab filters and contact → row mapping. */
export const PLAYER_TABS = ["active", "completed", "paused", "onboarding"] as const;
export type PlayerTab = typeof PLAYER_TABS[number];
export const tabLabels: Record<PlayerTab, string> = { active: "Active Players", completed: "Completed Players", paused: "Paused Players", onboarding: "Onboarding" };

export type GhlField = { id: string; name?: string; fieldKey?: string };
export type GhlContact = { id: string; type?: string; dateOfBirth?: string | number | null; tags?: string[]; firstName?: string; lastName?: string; email?: string; phone?: string; contactName?: string; customFields?: { id?: string; value?: unknown }[] };
export type GhlFilter = { field: string; operator: string; value?: string };

/** GHL custom-field labels per column, best match first. Ported from the legacy admin's FIELD_DEFS. */
export const FIELD_LABELS = {
  programStatus: ["Program Status", "Player Status", "Portal Status"],
  passportCountry: ["Passport Country", "Passport Countries", "Passports Held", "Passport Held"],
  primaryPosition: ["Form | Video Highlights Service > Primary Position", "Primary Position"],
  secondaryPosition: ["Form | Video Highlights Service > Secondary Position", "Secondary Position"],
  cvUrl: ["Approved CV Link", "Additional Info > CV", "Additional Info > CV Link", "CV Link", "CV", "CV URL"],
  videoUrl: ["Additional Info > Video Highlight", "Additional Info > Video Highlights", "Video Highlight", "Video Highlights", "Video Highlights Link", "Video Link", "Video URL"],
  tmUrl: ["Additional Info > Transfermarkt Link", "Transfermarkt Link", "TM URL", "Transfermarkt URL"],
  partnerAccess: ["Partner Access", "Partner", "Partners"],
  preferredCountries: ["Countries Preferred", "Country Preferences", "Preferred Countries"],
  currentClub: ["Current Club", "Current Team"],
  paymentPlan: ["Payment Plan"],
} as const;
export type FieldKey = keyof typeof FIELD_LABELS;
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

/**
 * Tab membership as server-side GHL filters, verified against the live API (the four tabs do not overlap):
 * Active = pro_pathway + shortlist_completed, not completed, not paused;
 * Completed = tag program_completed; Paused = Program Status "Pause";
 * Onboarding = pro_pathway, no shortlist_completed yet, no Program Status yet.
 */
export function tabFilters(tab: PlayerTab, defs: FieldDefs): GhlFilter[] {
  const status = defs.programStatus[0];
  if (!status) throw new Error("GHL custom field “Program Status” was not found.");
  const statusField = `customFields.${status.id}`;
  const tag = (operator: "contains" | "not_contains", value: string): GhlFilter => ({ field: "tags", operator, value });
  switch (tab) {
    case "active": return [tag("contains", "pro_pathway"), tag("contains", "shortlist_completed"), tag("not_contains", "program_completed"), { field: statusField, operator: "not_eq", value: "Pause" }];
    case "completed": return [tag("contains", "program_completed")];
    case "paused": return [{ field: statusField, operator: "eq", value: "Pause" }];
    case "onboarding": return [tag("contains", "pro_pathway"), tag("not_contains", "shortlist_completed"), { field: statusField, operator: "not_exists" }];
  }
}

export const POSITIONS = ["GK", "RB", "CB", "LB", "CDM", "CM", "CAM", "RW", "LW", "ST"] as const;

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
  /** Why the player is paused (Paused tab only, from the portal's own record; empty when paused elsewhere). */
  pauseReason?: string;
  /** From GHL here; `/api/players` lays the portal's own value over it (plan 0071). */
  paymentPlan: PaymentPlan;
  /** Set on an Onboarding row that is a saved registration not approved yet (not a GHL contact): its status and when it was saved. */
  registration?: { status: RegistrationStatus; submittedAt: string };
};

/** The registration statuses listed in the Onboarding tab, before the player is approved and becomes a GHL contact. */
export const REGISTRATION_STATUSES = ["awaiting_payment", "pending_review", "changes_requested"] as const;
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

export function mapPlayer(contact: GhlContact, defs: FieldDefs): Player {
  const text = (key: FieldKey) => toList(customValue(contact, defs[key]));
  const positions = [...new Set([...text("primaryPosition"), ...text("secondaryPosition")].map(cleanPosition).filter(Boolean))];
  const countries = parsePassportCountries(customValue(contact, defs.passportCountry));
  const name = titleCase((contact.contactName || `${contact.firstName ?? ""} ${contact.lastName ?? ""}`).trim()) || "Unnamed player";
  return {
    id: contact.id, name,
    // Window has no GHL field; it lives in the legacy overlay until phase 2.
    window: "Single",
    passportRegion: getPassportRegion(countries), passportCountry: countries, positions,
    partners: text("partnerAccess"), paymentPlan: planFromGhl(customValue(contact, defs.paymentPlan)),
    age: ageFrom(contact.dateOfBirth), preferredCountries: customValues(contact, defs.preferredCountries), club: toList(customValue(contact, defs.currentClub)).join(", "),
    cvUrl: safeUrl(customValue(contact, defs.cvUrl)), videoUrl: safeUrl(customValue(contact, defs.videoUrl)), tmUrl: safeUrl(customValue(contact, defs.tmUrl)),
  };
}

/** Date of birth as YYYY-MM-DD (UTC), or null for a missing or invalid date. Same inputs as `ageFrom`. */
export function birthDate(dob: string | number | null | undefined): string | null {
  let born: Date;
  if (typeof dob === "number") born = new Date(dob);
  else if (typeof dob === "string" && /^\d{4}-\d{2}-\d{2}/.test(dob)) born = new Date(`${dob.slice(0, 10)}T00:00:00Z`);
  else return null;
  return Number.isNaN(born.getTime()) ? null : born.toISOString().slice(0, 10);
}

/** Which Players list the contact is in, by the same rules as `tabFilters`; null when it is in none (no pro_pathway tag yet). */
export function playerList(tags: readonly string[], programStatus: string): PlayerTab | null {
  if (tags.includes("program_completed")) return "completed";
  if (programStatus === PAUSED_STATUS) return "paused";
  if (!tags.includes("pro_pathway")) return null;
  if (tags.includes("shortlist_completed")) return "active";
  return programStatus ? null : "onboarding";
}

/** One player for the Player Detail page (plan 0068): the table row plus date of birth, email, phone, Program Status and the list the player is in. */
export type PlayerDetailFields = Player & { dateOfBirth: string | null; email: string; phone: string; programStatus: string; list: PlayerTab | null };

export function mapPlayerDetail(contact: GhlContact, defs: FieldDefs): PlayerDetailFields {
  const programStatus = String(customValue(contact, defs.programStatus) ?? "").trim();
  return {
    ...mapPlayer(contact, defs), dateOfBirth: birthDate(contact.dateOfBirth), email: (contact.email ?? "").trim(), phone: (contact.phone ?? "").trim(),
    programStatus, list: playerList(contact.tags ?? [], programStatus),
  };
}

/** Advanced filters, applied after the tab's players are loaded (most cannot run inside GHL). Lists match any entry. */
export type AdvancedFilters = {
  countries?: string[]; partners?: string[]; preferred?: string[]; positions?: string[];
  ageMin?: number; ageMax?: number;
  /** Has a Transfermarkt link. */
  tm?: boolean;
  /** Signed = has a real current club; free agent = blank or a placeholder (see `isFreeAgent`). */
  club?: "signed" | "free_agent";
  status?: "EU" | "Non-EU";
};

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const anyMatch = (wanted: readonly string[], have: readonly string[], loose: boolean) =>
  wanted.some(item => have.some(entry => (loose ? fold(entry).includes(fold(item)) : fold(entry) === fold(item))));

export function hasAdvanced(filters: AdvancedFilters) {
  return !!(filters.countries?.length || filters.partners?.length || filters.preferred?.length || filters.positions?.length || filters.ageMin !== undefined || filters.ageMax !== undefined || filters.tm !== undefined || filters.club || filters.status);
}

export function matchesAdvanced(player: Player, filters: AdvancedFilters): boolean {
  if (filters.countries?.length && !anyMatch(filters.countries, player.passportCountry, true)) return false;
  if (filters.partners?.length && !anyMatch(filters.partners, player.partners, false)) return false;
  if (filters.preferred?.length && !anyMatch(filters.preferred, player.preferredCountries, true)) return false;
  if (filters.positions?.length && !anyMatch(filters.positions, player.positions, false)) return false;
  if (filters.ageMin !== undefined || filters.ageMax !== undefined) {
    if (player.age === null || player.age < (filters.ageMin ?? 0) || player.age > (filters.ageMax ?? 120)) return false;
  }
  if (filters.tm !== undefined && !!player.tmUrl !== filters.tm) return false;
  if (filters.club === "signed" && isFreeAgent(player.club)) return false;
  if (filters.club === "free_agent" && !isFreeAgent(player.club)) return false;
  if (filters.status && player.passportRegion !== filters.status) return false;
  return true;
}

/** Query string for the players API; empty filters add nothing. */
export function filtersToParams(filters: AdvancedFilters, params = new URLSearchParams()) {
  for (const key of ["countries", "partners", "preferred", "positions"] as const) for (const value of filters[key] ?? []) params.append(key, value);
  if (filters.ageMin !== undefined) params.set("ageMin", String(filters.ageMin));
  if (filters.ageMax !== undefined) params.set("ageMax", String(filters.ageMax));
  if (filters.tm !== undefined) params.set("tm", filters.tm ? "1" : "0");
  if (filters.club) params.set("club", filters.club);
  if (filters.status) params.set("status", filters.status);
  return params;
}

/** Number of filter groups in use (the age range counts once). */
export function countAdvanced(filters: AdvancedFilters) {
  return [filters.countries?.length, filters.partners?.length, filters.preferred?.length, filters.positions?.length, filters.ageMin !== undefined || filters.ageMax !== undefined, filters.tm !== undefined, filters.club, filters.status].filter(Boolean).length;
}

export const AGE_BOUNDS = { min: 14, max: 40 } as const;

/** Editable state of the Advanced filters modal: every group has an on/off checkbox. */
export type FilterDraft = {
  on: Record<"countries" | "age" | "partners" | "window" | "preferred" | "positions" | "tm" | "club" | "status", boolean>;
  countries: string[]; partners: string[]; preferred: string[]; positions: string[];
  age: [number, number]; tm: boolean; club: "" | "signed" | "free_agent"; status: "" | "EU" | "Non-EU";
};

export function draftFromFilters(filters: AdvancedFilters): FilterDraft {
  return {
    on: { countries: !!filters.countries?.length, age: filters.ageMin !== undefined || filters.ageMax !== undefined, partners: !!filters.partners?.length, window: false, preferred: !!filters.preferred?.length, positions: !!filters.positions?.length, tm: filters.tm !== undefined, club: !!filters.club, status: !!filters.status },
    countries: filters.countries ?? [], partners: filters.partners ?? [], preferred: filters.preferred ?? [], positions: filters.positions ?? [],
    age: [filters.ageMin ?? 18, filters.ageMax ?? 23], tm: filters.tm ?? true, club: filters.club ?? "", status: filters.status ?? "",
  };
}

/** Only groups that are switched on and have a value become filters. Positions are limited to the known codes. */
export function filtersFromDraft(draft: FilterDraft): AdvancedFilters {
  const out: AdvancedFilters = {};
  if (draft.on.countries && draft.countries.length) out.countries = draft.countries;
  if (draft.on.partners && draft.partners.length) out.partners = draft.partners;
  if (draft.on.preferred && draft.preferred.length) out.preferred = draft.preferred;
  if (draft.on.positions) {
    const known = draft.positions.map(value => POSITIONS.find(code => code.toLowerCase() === value.trim().toLowerCase())).filter((code): code is typeof POSITIONS[number] => !!code);
    if (known.length) out.positions = [...new Set(known)];
  }
  if (draft.on.age) { out.ageMin = Math.min(...draft.age); out.ageMax = Math.max(...draft.age); }
  if (draft.on.tm) out.tm = draft.tm;
  if (draft.on.club && draft.club) out.club = draft.club;
  if (draft.on.status && draft.status) out.status = draft.status;
  return out;
}

/** Text copied by the Profile button: the name, then CV, video and Transfermarkt links ("n/a" when missing). */
export function profileText(player: Pick<Player, "name" | "cvUrl" | "videoUrl" | "tmUrl">) {
  return [player.name, `- CV - ${player.cvUrl || "n/a"}`, `- Video - ${player.videoUrl || "n/a"}`, `- TM - ${player.tmUrl || "n/a"}`].join("\n");
}

export const WORKFLOW_ACTIONS = ["complete", "pause", "unpause", "renew"] as const;
export type WorkflowAction = typeof WORKFLOW_ACTIONS[number];
export const PAUSE_REASON_MAX = 1000;
export const PAUSED_STATUS = "Pause";

export type WorkflowPlan = { error: string } | { error?: undefined; addTags: string[]; removeTags: string[]; programStatus?: typeof PAUSED_STATUS | "" };

/**
 * What an action changes in GHL, or why it cannot run (HTTP 409). Tags are applied first, then Program Status.
 * Each plan is safe to repeat: a retry after a half-applied action finishes the job instead of failing.
 */
export function planWorkflow(action: WorkflowAction, tags: readonly string[], programStatus: string): WorkflowPlan {
  const has = (...names: string[]) => names.some(name => tags.includes(name));
  const paused = has("program_paused") || programStatus === PAUSED_STATUS;
  if (action === "renew") {
    const done = ["program_complete", "program_completed"].filter(tag => tags.includes(tag));
    return done.length ? { addTags: [], removeTags: done } : { error: "This player is not completed." };
  }
  if (action === "unpause") {
    return paused ? { addTags: [], removeTags: has("program_paused") ? ["program_paused"] : [], programStatus: "" } : { error: "This player is not paused." };
  }
  if (!has("shortlist_completed", "shortlist_complete")) return { error: "This player must have the shortlist_completed tag first." };
  if (action === "complete") {
    const done = has("program_completed");
    if (done && !paused) return { error: "This player is already completed." };
    return { addTags: done ? [] : ["program_completed"], removeTags: has("program_paused") ? ["program_paused"] : [], programStatus: programStatus === PAUSED_STATUS ? "" : undefined };
  }
  if (has("program_completed", "program_complete")) return { error: "Completed players must be renewed before they can be paused." };
  if (has("program_paused") && programStatus === PAUSED_STATUS) return { error: "This player is already paused." };
  return { addTags: has("program_paused") ? [] : ["program_paused"], removeTags: [], programStatus: PAUSED_STATUS };
}
