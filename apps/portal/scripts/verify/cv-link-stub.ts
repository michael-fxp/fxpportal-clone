/**
 * Local QA only (issue #652): a GHL on one loopback port that ACCEPTS the CV Link write of "Switch CV links to the portal" and logs every request, so a run proves what was written.
 * It reads no env file and calls nothing outside. The contacts are the made-up players of `cv-import-players.ts`, each with its "CV Link" (qa-cv-ed already holds its portal link);
 * a PUT /contacts/<id> applies `customFields` (`field_value` by id) and prints the fields it got; any other write is refused with 405.
 * Two players are set up for the failure cases: `qa-cv-bo` has saved positions that break the position rule (4 positions; the switch must still change only the CV Link), and every contact in
 * CV_LINK_STUB_REFUSE (comma separated contact IDs, none by default) is refused with a 422, as GHL refuses one contact's change (the switch must skip and list that player).
 * Stub-only endpoints: GET /_log (every request so far, with bodies) and GET /_state (each contact's CV Link now).
 *
 *   pnpm --filter @fxp/portal verify:cv-link-stub        port 4652 (CV_LINK_STUB_PORT); CV_LINK_STUB_ORIGIN (default http://127.0.0.1:3102) is qa-cv-ed's portal link
 *
 * Point a LOCAL portal run at it with GHL_API_BASE=http://127.0.0.1:4652 and GHL_READ_ONLY=false (the portal accepts a loopback address only, so this can never reach a real location).
 */
import { createServer } from "node:http";
import { isGhlRead } from "../../src/server/ghl";
import { CV_IMPORT_PLAYERS } from "./cv-import-players";

const PORT = Number(process.env.CV_LINK_STUB_PORT ?? 4652), ORIGIN = process.env.CV_LINK_STUB_ORIGIN ?? "http://127.0.0.1:3102";
const CV_FIELD = "stub-cv-link", POSITION_FIELD = "stub-position";
const FIELDS = [{ id: CV_FIELD, name: "CV Link", fieldKey: "contact.cv_link", dataType: "TEXT" }, { id: POSITION_FIELD, name: "Primary Position", fieldKey: "contact.primary_position", dataType: "TEXT" }];
const REFUSED = new Set((process.env.CV_LINK_STUB_REFUSE ?? "").split(",").map(id => id.trim()).filter(Boolean));
/** Saved positions that break the position rule (up to 3 positions): such a player must still be switched. */
const TOO_MANY_POSITIONS: Record<string, string> = { "qa-cv-bo": "ST, CM, CB, LB" };
type Contact = { id: string; type: string; contactName: string; firstName: string; lastName: string; email: string; tags: string[]; customFields: { id: string; value: unknown }[] };
const linkOf = (player: typeof CV_IMPORT_PLAYERS[number]) => (player.contactId === "qa-cv-ed" ? `${ORIGIN}/cv/${player.contactId}` : player.link);
const contacts: Contact[] = CV_IMPORT_PLAYERS.map(player => ({
  id: player.contactId, type: "player", contactName: `${player.first} ${player.last}`, firstName: player.first, lastName: player.last, email: player.email, tags: ["pro_pathway", "shortlist_completed"],
  customFields: [...(linkOf(player) ? [{ id: CV_FIELD, value: linkOf(player) }] : []), ...(TOO_MANY_POSITIONS[player.contactId] ? [{ id: POSITION_FIELD, value: TOO_MANY_POSITIONS[player.contactId] }] : [])],
}));
const cvLink = (contact: Contact) => String(contact.customFields.find(field => field.id === CV_FIELD)?.value ?? "");
const log: { at: string; method: string; path: string; body?: unknown }[] = [];

createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", chunk => chunks.push(chunk as Buffer));
  request.on("end", () => {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${PORT}`), path = url.pathname, method = request.method ?? "GET";
    const json = (body: unknown, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
    if (path === "/_log") { json(log); return; }
    if (path === "/_state") { json(Object.fromEntries(contacts.map(contact => [contact.id, cvLink(contact)]))); return; }
    let body: unknown;
    try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined; } catch { body = undefined; }
    log.push({ at: new Date().toISOString(), method, path, ...(body === undefined ? {} : { body }) });
    if (!isGhlRead(method, path)) {
      const found = contacts.find(contact => path === `/contacts/${encodeURIComponent(contact.id)}`);
      if (method !== "PUT" || !found || !body || typeof body !== "object") { console.log(`REFUSED WRITE ${method} ${path}`); json({ error: "This stub takes only a PUT of a known contact." }, 405); return; }
      if (REFUSED.has(found.id)) { console.log(`REFUSED CONTACT ${path} (CV_LINK_STUB_REFUSE)`); json({ message: "This contact's change is refused (local stub)." }, 422); return; }
      const { customFields = [], ...standard } = body as { customFields?: { id: string; field_value: unknown }[] } & Record<string, unknown>;
      for (const entry of customFields) { const at = found.customFields.findIndex(field => field.id === entry.id); if (at >= 0) found.customFields[at] = { id: entry.id, value: entry.field_value }; else found.customFields.push({ id: entry.id, value: entry.field_value }); }
      Object.assign(found, standard);
      console.log(`WRITE PUT ${path} standard=[${Object.keys(standard).join(",")}] customFields=[${customFields.map(entry => entry.id).join(",")}]`);
      json({ contact: found });
      return;
    }
    if (path.startsWith("/locations/")) { json({ customFields: FIELDS }); return; }
    if (path === "/contacts/search") { json({ contacts, total: contacts.length }); return; }
    const found = contacts.find(contact => path === `/contacts/${encodeURIComponent(contact.id)}`);
    if (found) json({ contact: found }); else { console.log(`UNKNOWN ${method} ${path}`); json({ error: "Unknown." }, 404); }
  });
}).listen(PORT, "127.0.0.1", () => console.log(`GHL stub (accepts the CV Link write) on http://127.0.0.1:${PORT}`));
