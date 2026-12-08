/**
 * Local QA only (issue #488): GHL reads and the Google Drive and Docs answers for "Import approved CVs", on one loopback port. It reads no env file and calls nothing outside.
 * GHL: the field list and the made-up contacts of `cv-import-players.ts`, each with its "Approved CV Link"; any write is refused with 405 and printed.
 * Google: a LOCAL portal run with CV_IMPORT_LOCAL_ORIGIN sends `https://<host>/<path>` here as `/<host>/<path>` (`cvLocalFetch`). The answers copy Google's:
 * a public file redirects to drive.usercontent.google.com and serves a PDF; a private one redirects to accounts.google.com; a large one answers the virus scan page whose
 * download form (confirm=t) serves the PDF; a Doc's export redirects to a googleusercontent.com address with the PDF. Every Google request is printed.
 *
 *   pnpm --filter @fxp/portal verify:cv-import-stub        port 4600 (CV_IMPORT_STUB_PORT)
 *
 * Point the portal at it with GHL_API_BASE=http://127.0.0.1:4600 and CV_IMPORT_LOCAL_ORIGIN=http://127.0.0.1:4600 (a local run only).
 */
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { isGhlRead } from "../../src/server/ghl";
import { CV_IMPORT_PLAYERS } from "./cv-import-players";

const PORT = Number(process.env.CV_IMPORT_STUB_PORT ?? 4600), BASE = `http://127.0.0.1:${PORT}`;
async function cvPdf(line: string) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842]);
  [["Made-up approved CV (local QA, issue #488)", 18], [line, 14]].forEach(([text, size], at) => page.drawText(String(text), { x: 50, y: 780 - at * 30, size: Number(size), font }));
  return doc.save();
}
const PDFS: Record<string, Uint8Array> = { QaAnnPublicFile01: await cvPdf("QA Ann Drive (Google Drive file)"), QaCyLargeFile0001: await cvPdf("QA Cy Bigfile (after the virus scan page)"), QaDeeGoogleDoc001: await cvPdf("QA Dee Docs (Google Docs export)") };
const FIELDS = [{ id: "stub-cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link", dataType: "TEXT" }];
const contacts = CV_IMPORT_PLAYERS.map(player => ({
  id: player.contactId, type: "customer", contactName: `${player.first} ${player.last}`, firstName: player.first, lastName: player.last, email: player.email, tags: ["pro_pathway", "shortlist_completed"],
  customFields: player.link ? [{ id: "stub-cv", value: player.link }] : [],
}));
const pdf = (response: ServerResponse, bytes: Uint8Array) => { response.writeHead(200, { "content-type": "application/pdf", "content-length": String(bytes.length) }); response.end(bytes); };
const redirect = (response: ServerResponse, to: string) => { response.writeHead(303, { location: to }); response.end(); };
const SCAN = (id: string) => `<!doctype html><title>Google Drive - Virus scan warning</title><p>Google Drive can't scan this file for viruses.</p>
<form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="submit" value="Download anyway"><input type="hidden" name="id" value="${id}"><input type="hidden" name="export" value="download"><input type="hidden" name="confirm" value="t"></form>`;

createServer((request, response) => {
  const url = new URL(request.url ?? "/", BASE), path = url.pathname, method = request.method ?? "GET";
  const json = (body: unknown, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
  const id = url.searchParams.get("id") ?? "";
  if (path === "/drive.google.com/uc") {
    console.log(`GOOGLE ${method} drive.google.com/uc id=${id}`);
    if (id === "QaBoPrivateFile01") return redirect(response, "https://accounts.google.com/ServiceLogin?continue=https://drive.google.com/uc");
    if (id === "QaCyLargeFile0001") { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }); response.end(SCAN(id)); return; }
    return redirect(response, `https://drive.usercontent.google.com/download?id=${id}&export=download`);
  }
  if (path === "/drive.usercontent.google.com/download") {
    console.log(`GOOGLE ${method} drive.usercontent.google.com/download id=${id} confirm=${url.searchParams.get("confirm") ?? ""}`);
    if (id === "QaCyLargeFile0001" && url.searchParams.get("confirm") !== "t") { response.writeHead(200, { "content-type": "text/html" }); response.end(SCAN(id)); return; }
    if (PDFS[id]) return pdf(response, PDFS[id]);
    response.writeHead(404); response.end("gone"); return;
  }
  const doc = /^\/docs\.google\.com\/document\/d\/([^/]+)\/export$/.exec(path)?.[1];
  if (doc) { console.log(`GOOGLE ${method} docs.google.com export ${doc}`); return redirect(response, `https://doc-0c-docs.googleusercontent.com/export/${doc}`); }
  const exported = /^\/doc-0c-docs\.googleusercontent\.com\/export\/([^/]+)$/.exec(path)?.[1];
  if (exported && PDFS[exported]) { console.log(`GOOGLE ${method} googleusercontent export ${exported}`); return pdf(response, PDFS[exported]); }
  if (path.startsWith("/accounts.google.com/")) { response.writeHead(200, { "content-type": "text/html" }); response.end("<title>Sign in</title>"); return; }
  if (!isGhlRead(method, path)) { console.log(`REFUSED WRITE ${method} ${path}`); json({ error: "This stub refuses writes." }, 405); return; }
  if (path.startsWith("/locations/")) { json({ customFields: FIELDS }); return; }
  if (path === "/contacts/search") { json({ contacts, total: contacts.length }); return; }
  const found = contacts.find(contact => path === `/contacts/${encodeURIComponent(contact.id)}`);
  if (found) json({ contact: found }); else { console.log(`UNKNOWN ${method} ${path}`); json({ error: "Unknown." }, 404); }
}).listen(PORT, "127.0.0.1", () => console.log(`GHL and Google stub on ${BASE}`));
