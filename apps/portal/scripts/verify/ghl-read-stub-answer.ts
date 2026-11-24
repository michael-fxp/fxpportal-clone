import { isGhlRead } from "../../src/server/ghl";

/**
 * A made-up contact the stub serves besides the main one. `programStatus` fills the Program Status field. Plan 0084: `dateOfBirth` comes as GHL sends it (epoch
 * milliseconds or a date string), and `notes` fills a large text field, so the copy's writes go over one chunk.
 */
export type StubContact = { id: string; type: string; firstName: string; lastName: string; email: string; tags: string[]; programStatus?: string; dateOfBirth?: string | number | null; position?: string; notes?: string };
export type GhlStubOptions = { contactId: string; email: string; name: string; cvUrl: string; videoUrl: string; contacts?: StubContact[] };

/** The second contact every stub has: a parent of another type sharing the main contact's email, so import by email can be checked against it (plan 0083 step 6). */
export const parentOf = (options: Pick<GhlStubOptions, "email">): StubContact => ({ id: "local-parent", type: "lead", firstName: "Stub", lastName: "Parent", email: options.email, tags: [] });

/**
 * `count` made-up player-type contacts for the import (plan 0083), all on @example.test: they cycle through the four Players tabs by the GHL rule, and every fifth is in no
 * tab (no tags), so the preview shows new, skip and the "not in a list" warning. Plan 0084: the date of birth alternates between GHL's two forms (epoch milliseconds,
 * a date string), every player has a position, and `notes` characters of closer notes (0: none), so 12 players at the CLI default pass one 1.8 MB chunk.
 */
export function stubRoster(count: number, notes = 0): StubContact[] {
  const text = notes > 0 ? "Made-up closer notes. ".repeat(Math.ceil(notes / 22)).slice(0, notes) : "";
  const kinds: { tags: string[]; programStatus?: string }[] = [
    { tags: ["pro_pathway", "shortlist_completed"] }, { tags: ["pro_pathway"] }, { tags: ["program_completed"] }, { tags: ["pro_pathway", "shortlist_completed"], programStatus: "Pause" }, { tags: [] },
  ];
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    const dateOfBirth = index % 2 ? `200${index % 8}-0${1 + (index % 9)}-1${index % 10}` : Date.UTC(2003 + (index % 6), index % 12, 1 + (index % 27));
    return { id: `local-player-${number}`, type: "customer", firstName: "Stub", lastName: `Player ${number}`, email: `stub-player-${number}@example.test`, dateOfBirth, position: ["CB (3/4)", "ST (9)", "GK (1)"][index % 3], ...(text ? { notes: text } : {}), ...kinds[index % kinds.length] };
  });
}

type Served = Record<string, unknown> & { id: string; type: string; email: string; contactName: string; firstName: string; lastName: string };
/** The location's custom fields with GHL's keys and data types (plan 0084), as `GET /locations/{id}/customFields` answers. */
export const STUB_FIELDS = [
  { id: "stub-cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link", dataType: "TEXT" },
  { id: "stub-video", name: "Video Highlight", fieldKey: "contact.video_highlight", dataType: "TEXT" },
  { id: "stub-ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "MULTIPLE_OPTIONS" },
  { id: "stub-pos", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
  { id: "stub-notes", name: "Closer Meeting Notes", fieldKey: "contact.closer_meeting_notes", dataType: "LARGE_TEXT" },
  { id: "stub-passport", name: "Passport Countries", fieldKey: "contact.passport_countries", dataType: "MULTIPLE_OPTIONS" },
];

function served(options: GhlStubOptions): Served[] {
  const [firstName, ...rest] = options.name.split(" ");
  const main: Served = {
    id: options.contactId, type: "customer", contactName: options.name, firstName, lastName: rest.join(" "), email: options.email, dateOfBirth: null, tags: [],
    customFields: [{ id: "stub-cv", value: options.cvUrl }, { id: "stub-video", value: options.videoUrl }, { id: "stub-passport", value: ["England", "Philippines"] }, { id: "stub-pos", value: ["CM (8)"] }],
  };
  const other = [parentOf(options), ...(options.contacts ?? [])].map((contact): Served => ({
    id: contact.id, type: contact.type, contactName: `${contact.firstName} ${contact.lastName}`, firstName: contact.firstName, lastName: contact.lastName, email: contact.email,
    dateOfBirth: contact.dateOfBirth ?? null, tags: contact.tags,
    customFields: [...(contact.programStatus ? [{ id: "stub-ps", value: contact.programStatus }] : []), ...(contact.position ? [{ id: "stub-pos", value: [contact.position] }] : []), ...(contact.notes ? [{ id: "stub-notes", value: contact.notes }] : [])],
  }));
  return [main, ...other];
}

/**
 * What the local GHL stub answers. Reads only, by `isGhlRead`: the field list, one contact by id (with its real type), the duplicate search by email, and the contact
 * search (the `type` filter and the query applied, paged). Any other request is 405, so no write can pass for a success. Tested in tests/player-video-api.test.ts
 * against the real `getPlayer` and in tests/player-import-api.test.ts against the import.
 */
export function ghlStubAnswer(method: string, url: string, options: GhlStubOptions, body?: string): { status: number; body: unknown } {
  const path = url.split("?")[0];
  if (!isGhlRead(method, path)) return { status: 405, body: { error: "This stub refuses writes." } };
  const contacts = served(options);
  if (path.startsWith("/locations/")) return { status: 200, body: { customFields: STUB_FIELDS } };
  if (path === "/contacts/search/duplicate") {
    const email = (new URLSearchParams(url.split("?")[1] ?? "").get("email") ?? "").trim().toLowerCase();
    return { status: 200, body: { contact: contacts.find(contact => email && contact.email.toLowerCase() === email) ?? null } };
  }
  if (path === "/contacts/search") {
    const search = JSON.parse(body || "{}") as { page?: number; pageLimit?: number; query?: string; filters?: { field: string; operator: string; value?: string }[] };
    const type = search.filters?.find(filter => filter.field === "type" && filter.operator === "eq")?.value?.toLowerCase(), query = search.query?.trim().toLowerCase();
    const matches = contacts.filter(contact => (!type || contact.type === type) && (!query || [contact.email, contact.contactName].some(value => value.toLowerCase().includes(query))));
    const page = Math.max(1, search.page ?? 1), size = Math.max(1, search.pageLimit ?? 20);
    return { status: 200, body: { contacts: matches.slice((page - 1) * size, page * size), total: matches.length } };
  }
  const contact = contacts.find(entry => path === `/contacts/${encodeURIComponent(entry.id)}`);
  return contact ? { status: 200, body: { contact } } : { status: 400, body: { error: "Unknown contact." } };
}
