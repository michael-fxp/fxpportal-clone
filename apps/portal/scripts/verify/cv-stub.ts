/**
 * Local stand-ins for plan 0075's browser checks: a GHL stub and the stub CV form, on one loopback port. Run with `pnpm --filter @fxp/portal verify:cv-stub`.
 * It reads no env file and calls nothing outside. GHL reads are answered from the contacts below; any write is refused with 405 and printed, so the log shows that the portal only reads GHL.
 * The contacts' emails are made up and match the local accounts `verify:cv-seed` makes, apart from the mismatch contact.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.CV_STUB_PORT ?? 4599);
const contact = (id: string, name: string, email: string, extra: Record<string, unknown> = {}) => ({ id, type: "customer", contactName: name, email, dateOfBirth: "2006-01-01", tags: [], ...extra });
const CONTACTS: Record<string, ReturnType<typeof contact>> = Object.fromEntries([
  contact("cv-stub-a", "Stub Player A", "cv-player-a@example.test"),
  contact("cv-stub-b", "Stub Player B", "cv-player-b@example.test"),
  contact("cv-stub-old", "Stub Old Link", "cv-player-old@example.test", { customFields: [{ id: "cv", value: "https://example.test/old-cv.pdf" }] }),
  contact("cv-stub-mismatch", "Stub Mismatch", "someone-else@example.test"),
].map(item => [item.id, item]));
const FORM = `<!doctype html><meta charset="utf-8"><title>Stub CV form</title><body style="font-family:sans-serif;padding:24px"><h1>Stub CV form</h1><p>A local stand-in for the GHL form. It sends nothing.</p><label>Name <input></label></body>`;

createServer((request, response) => {
  const path = new URL(request.url ?? "/", `http://127.0.0.1:${PORT}`).pathname, json = (body: unknown, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
  console.log(`${request.method} ${path}`);
  if (path === "/cv-form") { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }); response.end(FORM); return; }
  if (request.method !== "GET") { console.log(`REFUSED WRITE ${request.method} ${path}`); json({ error: "The stub refuses writes." }, 405); return; }
  if (path.startsWith("/locations/")) { json({ customFields: [{ id: "cv", name: "CV Link" }] }); return; }
  const found = path.startsWith("/contacts/") ? CONTACTS[decodeURIComponent(path.slice("/contacts/".length))] : undefined;
  if (found) json({ contact: found }); else json({ error: "missing" }, 400);
}).listen(PORT, "127.0.0.1", () => console.log(`GHL stub and CV form on http://127.0.0.1:${PORT} (form at /cv-form)`));
