export type GhlStubOptions = { contactId: string; email: string; name: string; cvUrl: string; videoUrl: string };

/** What the local GHL stub answers: the field list and one contact, for GET only. Anything else is 405, so no write can pass for a success. Tested in tests/player-video-api.test.ts against the real `getPlayer`. */
export function ghlStubAnswer(method: string, url: string, options: GhlStubOptions): { status: number; body: unknown } {
  if (method !== "GET") return { status: 405, body: { error: "This stub refuses writes." } };
  const path = url.split("?")[0];
  if (path.startsWith("/locations/")) return { status: 200, body: { customFields: [{ id: "stub-cv", name: "Approved CV Link" }, { id: "stub-video", name: "Video Highlight" }] } };
  if (path !== `/contacts/${encodeURIComponent(options.contactId)}`) return { status: 400, body: { error: "Unknown contact." } };
  const [firstName, ...rest] = options.name.split(" ");
  return { status: 200, body: { contact: {
    id: options.contactId, type: "customer", contactName: options.name, firstName, lastName: rest.join(" "), email: options.email, dateOfBirth: null, tags: [],
    customFields: [{ id: "stub-cv", value: options.cvUrl }, { id: "stub-video", value: options.videoUrl }],
  } } };
}
