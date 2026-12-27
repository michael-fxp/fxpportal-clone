import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as cvImportRoute } from "../src/app/api/players/import/cvs/route";
import { POST as attachRoute } from "../src/app/api/cv-review/[id]/attach/route";
import { GET as ownFileRoute } from "../src/app/api/player/cv/file/route";
import { PlayerClubCard } from "../src/components/player-club-card";
import { CvAdminSummary } from "../src/components/cv-card";
import { cvHistoryItems, cvSourceLabel } from "../src/components/cv-review-detail";
import { CV_ATTACHED_NOTE, CV_ATTACHED_WITH_COPY_NOTE, CV_IMPORTED_NOTE, CV_IMPORT_FAILURE_LABEL, GOOGLE_FILE_ID, checkApprovedPdf, cvCountsText, cvFetchPlan, cvImportHostAllowed, cvRedirectAllowed, cvRunText, driveConfirmUrl, pdfEncrypted } from "../src/lib/cv-ghl-import";
import type { CvImportReport } from "../src/lib/cv-ghl-import";
import { cvDownload, shareCardPath } from "../src/lib/club-card";
import { cvPhase } from "../src/lib/player-wizard";
import { cvSummary, readCvReview } from "../src/server/cv";
import { fetchApprovedCv, importApprovedCvs } from "../src/server/cv-ghl-import";
import { localRewrite } from "../src/server/cv-ghl-import-runtime";
import { clubCard, publicClubCard } from "../src/server/player-card";
import type { CvRow } from "../src/server/cv";
import { readPartnerSection } from "../src/server/cv-redact";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";
import { ACTIVE, ORIGIN, STUB, audits, configFor, cookieFor, count, fakeGhl, ghlFetch, importWorld, person, routeRequest, withBindings, seedPlayers as seedFromGhl } from "./player-import-fixtures";

/*
 * Issue #488 (epic #474 W3): Import approved CVs from the GHL "Approved CV Link", and Attach approved CV. GHL is the fake, the file storage is a stubbed fetch, mail would need a
 * mailer that none of these paths has; nothing leaves the process. Names and emails are made up (@example.test).
 */
// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF");
const LOCKED = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Encrypt 2 0 R >>\n%%EOF");
const STORE = "https://storage.googleapis.com/msgsndr/loc/media";
const link = (name: string) => `${STORE}/${name}`;

/** The file storage: `files` by link; anything else a test names. Records every fetch. */
type Storage = { files: Record<string, Response | (() => Response | Promise<Response>)>; calls: string[] };
let ghl: FakeGhl = fakeGhl(), storage: Storage = { files: {}, calls: [] };
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(STUB)) return ghlFetch(ghl)(url, init);
    storage.calls.push(url);
    const answer = storage.files[url];
    if (!answer) throw new Error("Network is off in tests.");
    return typeof answer === "function" ? answer() : answer.clone();
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

const pdfResponse = (bytes: Uint8Array = PDF, headers: Record<string, string> = {}) => new Response(bytes, { headers: { "content-type": "application/pdf", ...headers } });
const withLink = (contact: FakeContact, url: string): FakeContact => ({ ...contact, customFields: [...contact.customFields, { id: "cv", value: url }] });
const quiet = () => { const errors = console.error, log = console.log, lines: string[] = []; console.error = (...a: unknown[]) => { lines.push(a.join(" ")); }; console.log = (...a: unknown[]) => { lines.push(a.join(" ")); }; return { lines, restore: () => { console.error = errors; console.log = log; } }; };
const ADMIN = { id: "admin-1" };
const accountDeps = (database: D1Database) => ({ database, environment: "production" as const, testRecipients: [] });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
async function multipart(path: string, cookie: string, file: File, partner?: File) {
  const form = new FormData();
  form.append("file", file);
  if (partner) form.append("partner", partner);
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }, body });
}
const pdfFile = (bytes: Uint8Array = PDF, name = "approved.pdf") => new File([bytes], name, { type: "application/pdf" });
const cvRow = (database: D1Database, id: string) => database.prepare("SELECT * FROM player_cvs WHERE contact_id = ?").bind(id).first<Record<string, string | null>>();

/** Imports the players (with accounts, no email) from the fake GHL. */
async function seedPlayers(database: D1Database, contacts: FakeContact[]) {
  ghl = fakeGhl(contacts);
  await seedFromGhl(configFor(ghl), database, ADMIN, contacts.map(contact => ({ contactId: contact.id, status: "active" as const })), accountDeps(database));
}

test("the host allow-list: GHL file storage, Google Drive files and Google Docs over HTTPS only; Discord and other sites are refused", () => {
  for (const url of [link("a.pdf"), "https://msgsndr.storage.googleapis.com/x.pdf", "https://msgsndr-private.storage.googleapis.com/x.pdf", "https://assets.cdn.filesafe.space/loc/x.pdf"]) assert.ok(cvImportHostAllowed(url), url);
  for (const url of ["http://storage.googleapis.com/msgsndr/a.pdf", "https://storage.googleapis.com/other-bucket/a.pdf", "https://evil.example.com/msgsndr/a.pdf", "https://cdn.discordapp.com/attachments/1/2/cv.pdf",
    "https://user:pw@assets.cdn.filesafe.space/x.pdf", "https://assets.cdn.filesafe.space:8443/x.pdf", "not a link", "", "http://127.0.0.1:4600/cv.pdf", "https://player.example.com/cv.pdf"]) assert.ok(!cvImportHostAllowed(url), url);
});

test("Google Drive and Docs links: each form maps to the download or export address; only a strict file ID is accepted", () => {
  const ID = "1AbC_dEf-GhIjKlMnOpQ";
  const download = `https://drive.google.com/uc?export=download&id=${ID}`;
  for (const url of [`https://drive.google.com/file/d/${ID}/view?usp=sharing`, `https://drive.google.com/file/d/${ID}/view`, `https://drive.google.com/file/d/${ID}`, `https://drive.google.com/file/d/${ID}/edit`,
    `https://drive.google.com/open?id=${ID}`, `https://drive.google.com/uc?id=${ID}&export=download`, `https://drive.google.com/uc?id=${ID}`])
    assert.deepEqual(cvFetchPlan(url), { kind: "drive", id: ID, url: download }, url);
  for (const url of [`https://docs.google.com/document/d/${ID}/edit?usp=sharing`, `https://docs.google.com/document/d/${ID}`])
    assert.deepEqual(cvFetchPlan(url), { kind: "docs", id: ID, url: `https://docs.google.com/document/d/${ID}/export?format=pdf` }, url);
  for (const url of ["https://drive.google.com/file/d/short/view", "https://drive.google.com/file/d/abc%2F..%2Fx1234567/view", `https://drive.google.com/file/d/${ID}.pdf/view`, `https://drive.google.com/open?id=${ID}%26x%3D1`,
    `https://drive.google.com/open?id=${ID}&id=x`.replace(`id=${ID}&`, "id=bad!id12345&"), `https://drive.google.com/drive/folders/${ID}`, `http://drive.google.com/file/d/${ID}/view`, `https://drive.google.com:444/file/d/${ID}/view`,
    `https://docs.google.com/spreadsheets/d/${ID}/edit`, `https://docs.google.com/document/d/short/edit`, `https://drive.google.com.evil.example/file/d/${ID}/view`])
    assert.equal(cvFetchPlan(url), null, url);
  assert.ok(GOOGLE_FILE_ID.test(ID) && !GOOGLE_FILE_ID.test("abc") && !GOOGLE_FILE_ID.test(`${ID}/x`) && !GOOGLE_FILE_ID.test(`${ID}?a=1`));
  const drive = cvFetchPlan(`https://drive.google.com/file/d/${ID}/view`)!;
  for (const url of ["https://drive.usercontent.google.com/download?id=x", "https://doc-0s-1c-docs.googleusercontent.com/docs/x", "https://drive.google.com/uc?id=x"]) assert.ok(cvRedirectAllowed(drive, url), url);
  for (const url of ["https://evil.example.com/x", "http://drive.usercontent.google.com/x", "https://googleusercontent.com.evil.example/x", "https://docs.google.com/x", "https://storage.googleapis.com/msgsndr/x"]) assert.ok(!cvRedirectAllowed(drive, url), url);
  assert.ok(cvRedirectAllowed(cvFetchPlan(`https://docs.google.com/document/d/${ID}/edit`)!, "https://docs.google.com/document/d/x/export?format=pdf"));
});

test("the virus scan page: the download form (or an old confirm link) gives the confirmed address", () => {
  const form = `<html><body><form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="submit" value="Download anyway"/>
    <input type="hidden" name="id" value="1AbC_dEf-GhIjKlMnOpQ"><input type="hidden" name="export" value="download"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="u-1"></form></body></html>`;
  assert.equal(driveConfirmUrl(form, "https://drive.google.com/uc?export=download&id=1AbC_dEf-GhIjKlMnOpQ"), "https://drive.usercontent.google.com/download?id=1AbC_dEf-GhIjKlMnOpQ&export=download&confirm=t&uuid=u-1");
  assert.equal(driveConfirmUrl('<a id="uc-download-link" href="/uc?export=download&amp;confirm=AbCd&amp;id=1AbC_dEf-GhIjKlMnOpQ">Download anyway</a>', "https://drive.google.com/uc?export=download&id=1AbC_dEf-GhIjKlMnOpQ"),
    "https://drive.google.com/uc?export=download&confirm=AbCd&id=1AbC_dEf-GhIjKlMnOpQ");
  assert.equal(driveConfirmUrl("<html>Sign in</html>", "https://drive.google.com/uc"), null);
});

test("the PDF check: a PDF passes; empty, oversize, not a PDF and password protected are refused", () => {
  assert.equal(checkApprovedPdf(PDF), null);
  assert.equal(checkApprovedPdf(new Uint8Array()), "empty");
  assert.equal(checkApprovedPdf(new TextEncoder().encode("<html>Sign in</html>")), "not_pdf");
  assert.equal(checkApprovedPdf(LOCKED), "protected");
  assert.ok(pdfEncrypted(LOCKED) && !pdfEncrypted(PDF));
  const big = new Uint8Array(10 * 1024 * 1024 + 1); big.set(PDF);
  assert.equal(checkApprovedPdf(big), "too_large");
});

test("the fetch: status, size, timeout and redirects; a redirect only to an allowed host", async () => {
  const stub = (answers: Record<string, () => Response | Promise<Response>>) => (async (input: unknown) => { const answer = answers[String(input)]; if (!answer) throw new Error("off"); return answer(); }) as typeof fetch;
  assert.deepEqual(await fetchApprovedCv("https://drive.google.com/x.pdf", { fetchImpl: stub({}) }), { ok: false, reason: "host" });
  const good = await fetchApprovedCv(link("Ann%20CV.pdf"), { fetchImpl: stub({ [link("Ann%20CV.pdf")]: () => pdfResponse() }) });
  assert.ok(good.ok && good.fileName === "Ann CV.pdf" && good.bytes.length === PDF.length);
  assert.deepEqual(await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({ [link("a.pdf")]: () => new Response("gone", { status: 404 }) }) }), { ok: false, reason: "status" });
  assert.deepEqual(await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({ [link("a.pdf")]: () => pdfResponse(PDF, { "content-length": String(11 * 1024 * 1024) }) }) }), { ok: false, reason: "too_large" });
  assert.deepEqual(await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({ [link("a.pdf")]: () => new Response("<html></html>") }) }), { ok: false, reason: "not_pdf" });
  assert.deepEqual(await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({ [link("a.pdf")]: () => pdfResponse(LOCKED) }) }), { ok: false, reason: "protected" });
  assert.deepEqual(await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({}) }), { ok: false, reason: "fetch" });
  const started = Date.now();
  assert.deepEqual(await fetchApprovedCv(link("slow.pdf"), { timeoutMs: 50, fetchImpl: stub({ [link("slow.pdf")]: () => new Promise<Response>(() => undefined) }) }), { ok: false, reason: "timeout" });
  assert.ok(Date.now() - started < 2000, "the timeout ends the fetch");
  const moved = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
  assert.deepEqual(await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({ [link("a.pdf")]: moved("https://evil.example.com/a.pdf") }) }), { ok: false, reason: "redirect" });
  const hop = await fetchApprovedCv(link("a.pdf"), { fetchImpl: stub({ [link("a.pdf")]: moved("https://assets.cdn.filesafe.space/loc/a.pdf"), "https://assets.cdn.filesafe.space/loc/a.pdf": () => pdfResponse() }) });
  assert.ok(hop.ok, "a redirect to an allowed host is followed");
  assert.deepEqual(await fetchApprovedCv(link("loop.pdf"), { fetchImpl: stub({ [link("loop.pdf")]: moved(link("loop.pdf")) }) }), { ok: false, reason: "redirect" }, "at most 3 redirects");
});

test("Google fetches: a direct download, the virus scan page followed once, a Docs export; private files, a bad redirect and an HTML page fail", async () => {
  const ID = "1AbC_dEf-GhIjKlMnOpQ", DL = `https://drive.google.com/uc?export=download&id=${ID}`, USER = `https://drive.usercontent.google.com/download?id=${ID}&export=download`;
  const calls: string[] = [];
  const stub = (answers: Record<string, () => Response>) => (async (input: unknown) => { calls.push(String(input)); const answer = answers[String(input)]; if (!answer) throw new Error("off"); return answer(); }) as typeof fetch;
  const moved = (to: string) => () => new Response(null, { status: 303, headers: { location: to } });
  const html = (body: string) => () => new Response(body, { headers: { "content-type": "text/html" } });
  const view = `https://drive.google.com/file/d/${ID}/view?usp=sharing`;
  const direct = await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: moved(USER), [USER]: () => pdfResponse() }) });
  assert.ok(direct.ok && direct.fileName === "cv.pdf");
  const scan = `<form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="${ID}"><input type="hidden" name="confirm" value="t"></form>`;
  const confirmed = `https://drive.usercontent.google.com/download?id=${ID}&confirm=t`;
  calls.length = 0;
  assert.ok((await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: moved(USER), [USER]: html(scan), [confirmed]: () => pdfResponse() }) })).ok, "the virus scan page is followed");
  assert.deepEqual(calls, [DL, USER, confirmed]);
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: html(scan), [confirmed]: html(scan) }) }), { ok: false, reason: "not_pdf" }, "followed once only");
  const evilScan = scan.replace("https://drive.usercontent.google.com/download", "https://evil.example.com/download");
  calls.length = 0;
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: html(evilScan) }) }), { ok: false, reason: "not_pdf" }, "a form to another host is not followed");
  assert.deepEqual(calls, [DL]);
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: moved("https://accounts.google.com/ServiceLogin?continue=x") }) }), { ok: false, reason: "private" });
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: html("<title>Google Drive</title><p>You need access</p><a href='https://accounts.google.com/x'>Sign in</a>") }) }), { ok: false, reason: "private" });
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: () => new Response("no", { status: 403 }) }) }), { ok: false, reason: "private" });
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: html("<html><p>Something else</p></html>") }) }), { ok: false, reason: "not_pdf" });
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: moved("https://evil.example.com/cv.pdf") }) }), { ok: false, reason: "redirect" });
  assert.deepEqual(await fetchApprovedCv(view, { fetchImpl: stub({ [DL]: moved(USER), [USER]: () => pdfResponse(LOCKED) }) }), { ok: false, reason: "protected" });
  const docExport = `https://docs.google.com/document/d/${ID}/export?format=pdf`, docFile = "https://doc-0c-docs.googleusercontent.com/export/x";
  assert.ok((await fetchApprovedCv(`https://docs.google.com/document/d/${ID}/edit`, { fetchImpl: stub({ [docExport]: moved(docFile), [docFile]: () => pdfResponse() }) })).ok, "a Docs export");
  assert.deepEqual(await fetchApprovedCv(`https://docs.google.com/document/d/${ID}/edit`, { fetchImpl: stub({ [docExport]: moved("https://accounts.google.com/v3/signin") }) }), { ok: false, reason: "private" });
  assert.deepEqual(await fetchApprovedCv("https://cdn.discordapp.com/attachments/1/2/cv.pdf", { fetchImpl: stub({}) }), { ok: false, reason: "host" });
  assert.equal(CV_IMPORT_FAILURE_LABEL.private, "Link is not shared publicly (attach it by hand)");
});

test("the local rewrite (QA only) sends a Google address to the loopback stub, path and query kept", async () => {
  const seen: string[] = [], real = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => { seen.push(String(input)); return new Response("ok"); }) as typeof fetch;
  try { await localRewrite("http://127.0.0.1:4600")("https://drive.google.com/uc?export=download&id=1AbC_dEf-GhIjKlMnOpQ"); }
  finally { globalThis.fetch = real; }
  assert.deepEqual(seen, ["http://127.0.0.1:4600/drive.google.com/uc?export=download&id=1AbC_dEf-GhIjKlMnOpQ"]);
});

test("Check counts writes nothing; Import approved CVs imports good links, counts failures, sends nothing, and a rerun imports nothing twice", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    storage = { calls: [], files: {
      [link("ann.pdf")]: pdfResponse(), [link("bo.pdf")]: pdfResponse(),
      [link("cy.pdf")]: new Response("<html>not a pdf</html>", { headers: { "content-type": "text/html" } }),
      [link("di.pdf")]: () => pdfResponse(LOCKED),
      [link("ed.pdf")]: new Response("gone", { status: 404 }),
    } };
    await seedPlayers(database, [
      withLink(person("c-ann", "Ann", "One", { tags: ACTIVE }), link("ann.pdf")), withLink(person("c-bo", "Bo", "Two", { tags: ACTIVE }), link("bo.pdf")),
      withLink(person("c-cy", "Cy", "Three", { tags: ACTIVE }), link("cy.pdf")), withLink(person("c-di", "Di", "Four", { tags: ACTIVE }), link("di.pdf")),
      withLink(person("c-ed", "Ed", "Five", { tags: ACTIVE }), link("ed.pdf")), withLink(person("c-fi", "Fi", "Six", { tags: ACTIVE }), "https://drive.google.com/file/d/abc/view"),
      person("c-gu", "Gu", "Seven", { tags: ACTIVE }),
    ]);
    const admin = await cookieFor(database, "admin-1");
    const press = async (dryRun: boolean) => {
      const response = await withBindings(database, files, () => cvImportRoute(routeRequest("/api/players/import/cvs", { dryRun }, admin)), { APP_URL: "http://127.0.0.1:3000" });
      assert.equal(response.status, 200);
      return response.json() as Promise<CvImportReport>;
    };
    const dry = await press(true);
    assert.ok(dry.dryRun);
    assert.deepEqual(dry.counts, { wouldImport: 5, noLink: 1, badLink: 1, hasCv: 0, noAccount: 0, failedBefore: 0, waiting: 0, otherHosts: { "drive.google.com": 1 } });
    assert.match(cvCountsText(dry.counts), /5 CVs would be imported\. No link: 1\. Link not on Google Drive, Google Docs or GHL file storage: 1 \(drive\.google\.com \(1\)\)/);
    assert.deepEqual(storage.calls, [], "Check counts fetches nothing");
    assert.equal(await count(database, "player_cvs"), 0, "Check counts writes nothing");
    assert.equal(await count(database, "player_cv_imports"), 0);

    const run = await press(false);
    assert.ok(!run.dryRun);
    assert.deepEqual([run.imported, run.failed, run.skipped, run.remaining], [2, 4, 1, 0]);
    assert.match(cvRunText(run), /CVs imported: 2\. Failed: 4\. Skipped: 1\. No email sent\. Remaining: 0\./);
    assert.deepEqual(run.failures.map(item => [item.contactId, item.reason]), [["c-cy", "not_pdf"], ["c-di", "protected"], ["c-ed", "status"], ["c-fi", "host"]]);
    assert.equal(run.failures[0].name, "Cy Three");
    const ann = await cvRow(database, "c-ann");
    assert.deepEqual([ann?.status, ann?.source, ann?.file_name], ["approved", "own", "ann.pdf"]);
    assert.ok(ann?.approved_at && ann.file_key?.startsWith("cv/c-ann/"));
    assert.ok(await files.get(ann.file_key!), "the PDF is stored under cv/");
    const event = await database.prepare("SELECT from_status, to_status, note, actor_account_id FROM player_cv_events WHERE contact_id = 'c-ann'").first<Record<string, string>>();
    assert.deepEqual(event, { from_status: "not_started", to_status: "approved", note: CV_IMPORTED_NOTE, actor_account_id: "admin-1" });
    for (const id of ["c-cy", "c-di", "c-ed", "c-fi", "c-gu"]) assert.equal(await cvRow(database, id), null, `${id} is unchanged`);
    assert.ok(!storage.calls.some(url => url.includes("drive.google.com")), "a link outside the allow-list is never fetched");
    // Nothing is sent: no invitation, no notice, no mail evidence; GHL only read. The players here are invited accounts without a password, the case where a CV notice is stored
    // since issue #655, so this also proves the import is not one of the moves that tell a player.
    assert.ok((await database.prepare("SELECT COUNT(*) AS n FROM account WHERE role = 'player' AND status = 'invited'").first<{ n: number }>())!.n > 0, "invited players exist");
    assert.equal(await count(database, "notifications"), 0);
    assert.equal(await count(database, "invitations"), 0);
    assert.deepEqual(ghl.calls.filter(call => call.method !== "GET" && call.path !== "/contacts/search"), [], "no GHL write");
    const [audit] = await audits(database, "cv.ghl_import");
    assert.deepEqual([audit.metadata.imported, audit.metadata.failed, audit.metadata.importedIds], [2, 4, ["c-ann", "c-bo"]]);
    // Issue #667: each imported CV goes through the CV Link switch; with no confirmed partner copy its hosted link says CV not available, so GHL is not written and the CV history says why.
    assert.deepEqual((await audits(database, "cv.link_not_switched")).map(row => [row.actor_user_id, row.metadata]), ["c-ann", "c-bo"].map(contactId => ["admin-1", { contactId, reason: "no_partner_copy", trigger: "approval" }]));
    assert.doesNotMatch(audit.metadata_json + log.lines.join("\n"), /@example\.test|https?:\/\/|Ann One/, "audit and logs: counts and contact ids only");

    // A rerun: nothing imported twice, the failed contacts are not fetched again for the same link.
    const fetched = storage.calls.length;
    const again = await press(false);
    assert.deepEqual([again.imported, again.failed, again.remaining], [0, 0, 0]);
    assert.deepEqual([again.counts.hasCv, again.counts.failedBefore], [2, 4]);
    assert.equal(storage.calls.length, fetched, "a rerun fetches nothing");
    assert.equal(await count(database, "player_cvs"), 2);
    assert.equal(await count(database, "player_cv_events"), 2);
    assert.equal(again.failures.length, 4, "the report still lists who needs a CV attached");
  } finally { log.restore(); await proxy.dispose(); }
});

test("a press imports at most the batch; the rest remain for the next press", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    const contacts = ["a", "b", "c"].map(id => withLink(person(`c-${id}`, id.toUpperCase(), "Player", { tags: ACTIVE }), link(`${id}.pdf`)));
    storage = { calls: [], files: Object.fromEntries(contacts.map(contact => [link(`${contact.id.slice(2)}.pdf`), () => pdfResponse()])) };
    await seedPlayers(database, contacts);
    const first = await importApprovedCvs(database, files, ADMIN, false, { batch: 2 });
    assert.ok(!first.dryRun && first.imported === 2 && first.remaining === 1);
    const second = await importApprovedCvs(database, files, ADMIN, false, { batch: 2 });
    assert.ok(!second.dryRun && second.imported === 1 && second.remaining === 0);
    assert.equal(await count(database, "player_cvs WHERE status = 'approved'"), 3);
  } finally { log.restore(); await proxy.dispose(); }
});

test("a contact without a portal login is skipped; only an admin may import (403 staff, 401 signed out, 403 cross origin)", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    storage = { calls: [], files: { [link("ann.pdf")]: pdfResponse() } };
    ghl = fakeGhl([withLink(person("c-ann", "Ann", "One", { tags: ACTIVE }), link("ann.pdf"))]);
    // Imported before accounts existed: no login yet.
    await seedFromGhl(configFor(ghl), database, ADMIN, [{ contactId: "c-ann", status: "active" }]);
    const dry = await importApprovedCvs(database, files, ADMIN, true);
    assert.ok(dry.dryRun && dry.counts.noAccount === 1 && dry.counts.wouldImport === 0);
    const staff = await withBindings(database, files, async () => cvImportRoute(routeRequest("/api/players/import/cvs", { dryRun: false }, await cookieFor(database, "staff-1"))));
    assert.equal(staff.status, 403);
    assert.equal((await withBindings(database, files, () => cvImportRoute(routeRequest("/api/players/import/cvs", { dryRun: false })))).status, 401);
    const cross = await withBindings(database, files, async () => cvImportRoute(routeRequest("/api/players/import/cvs", { dryRun: false }, await cookieFor(database, "admin-1"), "POST", "https://evil.example.com")));
    assert.equal(cross.status, 403);
    assert.equal(await count(database, "player_cvs"), 0);
    assert.deepEqual(storage.calls, []);
  } finally { log.restore(); await proxy.dispose(); }
});

test("Attach approved CV: 200 for a contact with no CV, 409 when one exists, 403 for staff, 401 signed out; refuses a protected PDF; sends nothing", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    storage = { calls: [], files: {} };
    await seedPlayers(database, [person("c-ann", "Ann", "One", { tags: ACTIVE })]);
    const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
    const waits: Promise<unknown>[] = [];
    const attach = async (cookie: string, file = pdfFile()) => withBindings(database, files, async () => attachRoute(await multipart("/api/cv-review/c-ann/attach", cookie, file), params("c-ann")), { APP_URL: "http://127.0.0.1:3000" }, waits);
    assert.equal((await attach(staff)).status, 403);
    assert.equal((await attach("")).status, 401);
    assert.equal((await attach(admin, pdfFile(LOCKED))).status, 422, "a password-protected PDF is refused");
    assert.equal((await attach(admin, new File([new TextEncoder().encode("<html>")], "cv.pdf", { type: "application/pdf" }))).status, 415);
    assert.equal(await count(database, "player_cvs"), 0);
    const ok = await attach(admin);
    assert.deepEqual([ok.status, await ok.json()], [200, { status: "approved" }]);
    // Issue #667: after the response, the partner copy starts (no Worker here) and the CV Link switch follows; a CV with a text layer waits for its confirmed copy.
    await Promise.all(waits);
    assert.deepEqual((await audits(database, "cv.link_not_switched")).map(entry => entry.metadata), [{ contactId: "c-ann", reason: "no_partner_copy", trigger: "approval" }]);
    const row = await cvRow(database, "c-ann");
    assert.deepEqual([row?.status, row?.source, row?.file_name], ["approved", "own", "approved.pdf"]);
    const review = await readCvReview(database, "c-ann");
    assert.equal(review?.history[0].note, CV_ATTACHED_NOTE);
    assert.match(cvHistoryItems(review!.history, Date.now())[0].title, /Approved by admin-1 name: Attached by staff/);
    assert.equal(cvSourceLabel(review!), "Approved CV attached by staff");
    const conflict = await attach(admin);
    assert.equal(conflict.status, 409);
    assert.equal(await count(database, "player_cv_events"), 1);
    const unknown = await withBindings(database, files, async () => attachRoute(await multipart("/api/cv-review/c-nobody/attach", admin, pdfFile()), params("c-nobody")));
    assert.equal(unknown.status, 404);
    assert.equal((await database.prepare("SELECT status FROM account WHERE id = (SELECT player_account_id FROM player_cvs WHERE contact_id = 'c-ann')").first<{ status: string }>())?.status, "invited", "the player is invited: a CV notice is stored for them since issue #655, but a staff attach is not one");
    assert.equal(await count(database, "notifications"), 0);
    assert.equal(await count(database, "invitations"), 0);
    const [audit] = await audits(database, "cv.attached");
    assert.deepEqual(audit.metadata, { contactId: "c-ann" });
    assert.doesNotMatch(log.lines.join("\n"), /@example\.test|Ann One/);
  } finally { log.restore(); await proxy.dispose(); }
});

test("issue #742: Attach approved CV with a partner copy: a bad copy refuses the whole attach; a good one is the copy to review, and the CV Link waits for it", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    storage = { calls: [], files: {} };
    await seedPlayers(database, [person("c-ann", "Ann", "One", { tags: ACTIVE })]);
    const admin = await cookieFor(database, "admin-1"), waits: Promise<unknown>[] = [];
    const attach = async (partner: File) => withBindings(database, files, async () => attachRoute(await multipart("/api/cv-review/c-ann/attach", admin, pdfFile(), partner), params("c-ann")), { APP_URL: "http://127.0.0.1:3000" }, waits);
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const copy = pdfFile(new Uint8Array(await doc.save()), "partner.pdf");
    assert.equal((await attach(pdfFile())).status, 422, "the CV itself as the copy");
    assert.equal((await attach(pdfFile(LOCKED))).status, 422, "a password-protected copy");
    assert.equal((await attach(new File(["x"], "copy.png", { type: "image/png" }))).status, 415, "a picture");
    assert.equal(await count(database, "player_cvs"), 0, "nothing is approved with a bad copy");
    const ok = await attach(copy);
    assert.deepEqual([ok.status, await ok.json()], [200, { status: "approved", partnerCopy: "stored" }]);
    await Promise.all(waits);
    assert.deepEqual((await audits(database, "cv.link_not_switched")).map(entry => entry.metadata), [{ contactId: "c-ann", reason: "no_partner_copy", trigger: "approval" }]);
    const review = await readCvReview(database, "c-ann");
    assert.equal(review?.history[0].note, CV_ATTACHED_WITH_COPY_NOTE);
    assert.equal(cvSourceLabel(review!), "Approved CV attached by staff");
    const section = (await readPartnerSection({ DB: database, PORTAL_FILES: files }, (await database.prepare("SELECT * FROM player_cvs WHERE contact_id = 'c-ann'").first<CvRow>())!, "admin-1"))!.section;
    assert.equal(section.candidate?.state, "ready");
    assert.deepEqual((await audits(database, "cv.attached"))[0].metadata, { contactId: "c-ann", partnerCopy: true });
  } finally { log.restore(); await proxy.dispose(); }
});

test("a migrated player with an imported CV: CV step done, Download CV and Share card enabled on Me, the own file opens, staff see the Imported from GHL event", async () => {
  const { proxy, database, files } = await importWorld(), log = quiet();
  try {
    storage = { calls: [], files: { [link("ann.pdf")]: pdfResponse() } };
    await seedPlayers(database, [withLink(person("c-ann", "Ann", "One", { tags: ACTIVE }), link("ann.pdf"))]);
    await importApprovedCvs(database, files, ADMIN, false);
    const summary = await cvSummary(database, "c-ann");
    assert.equal(summary?.status, "approved");
    assert.equal(cvPhase(summary!.status), "done", "the CV step shows done");
    const download = cvDownload(summary);
    assert.deepEqual(download, { state: "ready", href: "/api/player/cv/file?download=1" });
    const card = await clubCard(database, { contactId: "c-ann", audience: "player", accountId: undefined, profile: { name: "Ann One", positions: ["ST"], age: 20, passportCountry: [] } });
    const html = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "player", contactHref: "/player/messages", download, shareUrl: shareCardPath("c-ann") }));
    assert.ok(html.includes('href="/api/player/cv/file?download=1"'), "Download CV is a working link");
    assert.ok(!html.includes("club-card-cv-reason"), "Download CV is not disabled");
    assert.ok(html.includes("Share card"));
    assert.ok(await publicClubCard(database, "c-ann"), "the shared card opens for an imported CV");
    // The player's own file route serves the imported PDF.
    const accountId = (await database.prepare("SELECT account_id FROM player_account_contacts WHERE contact_id = 'c-ann'").first<{ account_id: string }>())!.account_id;
    await database.prepare("UPDATE account SET status = 'active', password_reset_required = 0, emailVerified = 1 WHERE id = ?").bind(accountId).run();
    const own = await withBindings(database, files, async () => ownFileRoute(new Request(`${ORIGIN}/api/player/cv/file?download=1`, { headers: { host: "portal.test", cookie: await cookieFor(database, accountId) } })));
    assert.equal(own.status, 200);
    assert.equal(own.headers.get("content-type"), "application/pdf");
    assert.deepEqual(new Uint8Array(await own.arrayBuffer()), PDF);
    const review = await readCvReview(database, "c-ann");
    assert.match(cvHistoryItems(review!.history, Date.now())[0].title, /Approved by admin-1 name: Imported from GHL/);
    assert.equal(cvSourceLabel(review!), "Approved CV imported from GHL");
    assert.equal(cvSourceLabel({ source: "own", history: [] }), "Own CV, uploaded by the player");
    // Player Detail: an approved CV links to CV Review; with no CV, the summary offers Attach approved CV.
    assert.ok(renderToStaticMarkup(h(CvAdminSummary, { cv: null, contactId: "c-bo" })).includes('href="/cv-review/c-bo"'));
    assert.ok(renderToStaticMarkup(h(CvAdminSummary, { cv: null, contactId: "c-bo" })).includes("Attach approved CV"));
    assert.equal(CV_IMPORT_FAILURE_LABEL.protected, "PDF is password protected");
  } finally { log.restore(); await proxy.dispose(); }
});
