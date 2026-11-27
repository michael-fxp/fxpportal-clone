/**
 * Local QA only (issue #155): a stand-in for GHL on the loopback address that ACCEPTS the WhatsApp writes and records them, so a local run can show what the portal would ask GHL
 * to send. It never forwards anything: no real GHL, no WhatsApp. It answers the location's field list (the 9 "FXP WhatsApp <template>" fields), the duplicate search (one
 * contact), a contact read (that contact, with the email and phone given), the contact search (the player and the payer contacts), the contact update and the tag add/remove.
 *
 *   pnpm --filter @fxp/portal exec tsx scripts/verify/ghl-whatsapp-stub.ts --email pay-awaiting-payment@example.test --phone +12025550100 --record /tmp/ghl-wa.jsonl
 *   ... --port 4986                     another port (default 4986)
 *   curl -X POST 'http://127.0.0.1:4986/__stub?failTags=1'   the WhatsApp tag add answers 500 until set back to 0 (a WhatsApp-only failure)
 *   curl -X POST 'http://127.0.0.1:4986/__stub?email=...'    the contact's email from now on (a stale contact: wrong_recipient)
 *   curl -X POST 'http://127.0.0.1:4986/__stub?payers=2'     how many contacts the exact-phone search finds with the payer's number (0, 1 or 2; default 1; issue #155 part B)
 *   ... --payer-phone +12025550101      the payer's number (the seeded payer's by default); the payer contacts are local-wa-payer and local-wa-payer-2
 *
 * Each request is one JSON line in the --record file (method, path, body). The bodies hold the message values, set-password links included, so the file is for the local check
 * only; stdout gets the method and path alone. Point the portal at it with GHL_API_BASE=http://127.0.0.1:4986 and a dummy GHL_PRIVATE_TOKEN and GHL_LOCATION_ID.
 */
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { WHATSAPP_FIELDS } from "../../src/lib/whatsapp-fields";

const { values } = parseArgs({ options: { email: { type: "string", default: "player@example.test" }, phone: { type: "string", default: "+12025550100" }, contact: { type: "string", default: "local-wa-player" }, port: { type: "string", default: "4986" }, "payer-phone": { type: "string", default: "+12025550101" }, record: { type: "string", default: "/tmp/ghl-wa.jsonl" } } });
const state = { email: values.email!, phone: values.phone!, failTags: false, payers: 1 };
const payerIds = ["local-wa-payer", "local-wa-payer-2"];
const payerContact = (id: string) => ({ id, type: "customer", email: "payer@example.test", phone: values["payer-phone"]!, firstName: "Local", lastName: "Payer", customFields: [] });
const fields = WHATSAPP_FIELDS.map(row => ({ id: `stub-${row.template}`, name: row.field, fieldKey: `contact.${row.template}`, dataType: "LARGE_TEXT" }));
const json = (status: number, body: unknown) => ({ status, body: JSON.stringify(body) });

function answer(method: string, url: URL): { status: number; body: string } {
  if (url.pathname === "/__stub" && method === "POST") {
    if (url.searchParams.has("failTags")) state.failTags = url.searchParams.get("failTags") === "1";
    if (url.searchParams.has("email")) state.email = url.searchParams.get("email")!;
    if (url.searchParams.has("payers")) state.payers = Math.max(0, Math.min(2, Number(url.searchParams.get("payers")) || 0));
    return json(200, { failTags: state.failTags, payers: state.payers });
  }
  if (/^\/locations\/[^/]+\/customFields$/.test(url.pathname)) return json(200, { customFields: fields });
  if (url.pathname === "/contacts/search/duplicate") return json(200, { contact: { id: values.contact } });
  if (url.pathname === "/contacts/search") {
    const contacts = [{ id: values.contact, type: "customer", email: state.email, phone: state.phone }, ...payerIds.slice(0, state.payers).map(payerContact)];
    return json(200, { contacts, total: contacts.length });
  }
  const payer = payerIds.find(id => url.pathname === `/contacts/${id}` || url.pathname === `/contacts/${id}/tags`);
  if (payer && url.pathname.endsWith("/tags")) return state.failTags && method === "POST" ? json(500, { error: "stub: tag add refused" }) : json(200, { tags: [] });
  if (payer && method === "GET") return json(200, { contact: payerContact(payer) });
  if (payer && method === "PUT") return json(200, { contact: { id: payer } });
  if (url.pathname === `/contacts/${values.contact}/tags`) return state.failTags && method === "POST" ? json(500, { error: "stub: tag add refused" }) : json(200, { tags: [] });
  if (url.pathname === `/contacts/${values.contact}`) {
    if (method === "GET") return json(200, { contact: { id: values.contact, type: "customer", email: state.email, phone: state.phone, firstName: "Local", lastName: "Player", customFields: [] } });
    if (method === "PUT") return json(200, { contact: { id: values.contact } });
  }
  if (url.pathname === "/contacts/" && method === "POST") return json(200, { contact: { id: values.contact } });
  return json(404, { error: "stub: not handled" });
}

createServer((request, response) => {
  let body = "";
  request.on("data", chunk => { body += chunk; });
  request.on("end", () => {
    const method = request.method ?? "GET", url = new URL(request.url ?? "/", "http://127.0.0.1");
    const result = answer(method, url);
    if (url.pathname !== "/__stub") appendFileSync(values.record!, `${JSON.stringify({ at: new Date().toISOString(), method, path: url.pathname, status: result.status, body })}\n`);
    console.log(`${method} ${url.pathname} ${result.status}`);
    response.writeHead(result.status, { "content-type": "application/json" });
    response.end(result.body);
  });
}).listen(Number(values.port), "127.0.0.1", () => console.log(`GHL WhatsApp stub on http://127.0.0.1:${values.port}, recording to ${values.record}`));
