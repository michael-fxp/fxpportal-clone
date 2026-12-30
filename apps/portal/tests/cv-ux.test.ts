import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NotFoundPanel, RecordDataTable, SuggestionChips, UploadDropzone, applySuggestion } from "@fxp/design-system";
import { CvAdminSummary, CvCard } from "../src/components/cv-card";
import { CV_FAIL_HELP, CV_FAIL_REASONS, cvApproveBlock, cvHistoryItems } from "../src/components/cv-review-detail";
import { cvQueueColumns } from "../src/components/cv-review-page";
import { CV_PLAYER_LABEL, CV_STATUS_LABEL } from "../src/lib/cv";
import type { CvQueueRow, PlayerCv } from "../src/lib/cv";
import { cvProgress } from "../src/lib/cv-progress";
import { cvOpenedFor, cvOpenedKey, markCvOpened, openPdfProps, wasCvOpened } from "../src/lib/cv-opened";
import { NOT_FOUND_TITLE } from "../src/lib/not-found";
import { cvNeedsUploadEntry, readCvReview } from "../src/server/cv";
import { openPortalDb } from "./portal-db";

/* Plan 0087, the CV Upload UX redesign: one test per acceptance criterion that can be checked without a browser. Layout at 375px and dark mode are checked by /fxp-qa. */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-10T12:00:00.000Z");
const card = (cv: PlayerCv | null) => renderToStaticMarkup(createElement(CvCard, { cv, oldLink: "" }));
const own = (status: PlayerCv["status"], extra: Partial<PlayerCv> = {}): PlayerCv => ({ status, source: "own", note: null, hasFile: true, contactId: "c1", reviewUrl: null, ...extra });

test("1: Approve is blocked with no PDF and until the PDF is opened; the reason is visible; the server rule is unchanged", async () => {
  assert.match(cvApproveBlock(false, false), /no PDF/);
  assert.match(cvApproveBlock(false, true), /no PDF/, "opening nothing does not unlock it");
  assert.match(cvApproveBlock(true, false), /Open the PDF first/);
  assert.equal(cvApproveBlock(true, true), "");
  const source = await readFile("src/components/cv-review-detail.tsx", "utf8");
  assert.match(source, /disabled=\{busy\} aria-disabled=\{approveBlock \? true : undefined\} aria-describedby=\{approveBlock \? "cv-approve-block" : undefined\} onClick=\{\(\) => \{ if \(!approveBlock\) setDialog\("approve"\); \}\}/, "Approve stays focusable, is aria-disabled and guarded, and points at the reason");
  assert.equal(source.match(/href=\{fileHref\} \{\.\.\.pdfLink\}/g)?.length, 2, "PDF links open the PDF modal (plan 0104, issue #182): the check group's Open PDF (one group for both statuses since #653) and the CV card's PDF row");
  assert.match(source, /pdfModalLinkProps\(\(\) => setPdfOpen\(true\), setOpened\)/, "the click opens the modal; only a new tab unlocks on the click");
  assert.match(source, /<CvPdfModal [^\n]*src=\{fileHref\}[^\n]*onLoad=\{setOpened\} \/>/, "Approve unlocks on document load only (plan 0104, change 1: the modal has no Open in new tab)");
  assert.doesNotMatch(source, /onOpenInNewTab|downloadName/, "no new tab or download props on the modal");
  assert.match(source, /<ButtonGroup label=\{checkLabel\} stack>[\s\S]*>Open PDF<\/ButtonGroupLink>[\s\S]*>Approve<\/ButtonGroupItem>[\s\S]*>Fail the check<\/ButtonGroupItem>[\s\S]*<\/ButtonGroup>/, "Open PDF, Approve and Fail the check are one ButtonGroup (plan 0105)");
  assert.match(source, /const checkLabel = actions\.steps \? "Other actions" : actions\.failCheck \? "CV check" : "CV accuracy check";/, "the own check's group is still labelled CV check");
  assert.match(source, /markCvOpened\(openedKey\)/); assert.match(await readFile("src/components/cv-review-page.tsx", "utf8"), /openPdfProps\(\(\) => markCvOpened\(cvOpenedKey\(row\.contactId, row\.updatedAt\)\)\)/, "the queue link unlocks too");
  assert.equal(source.match(/Fail the check to ask/g)?.length, 1, "the no-PDF instruction is said once");
  assert.match(source, /<ButtonGroupItem disabled=\{busy\} onClick=\{\(\) => setDialog\("fail"\)\}/, "Fail the check only waits on busy");
  const server = await readFile("src/server/cv.ts", "utf8");
  assert.doesNotMatch(server, /opened/i, "no server rule about opening the PDF");
});

test("2: own_check wording follows the reader; the admin summary shows the admin text", () => {
  assert.equal(cvProgress("own_check", "own", "admin").steps[1].description, "Check the player's PDF");
  assert.equal(cvProgress("own_check", "own", "player").steps[1].description, "Quick check of your CV");
  const summary = renderToStaticMarkup(createElement(CvAdminSummary, { cv: own("own_check") }));
  assert.match(summary, /Check the player&#x27;s PDF/); assert.doesNotMatch(summary, /your CV/);
});

test("3: branded not-found pages from the design system; Open Player Detail is always offered", async () => {
  const panel = renderToStaticMarkup(createElement(NotFoundPanel, { backHref: "/", backLabel: "Back to the portal" }));
  assert.match(panel, /class="ds-not-found"/); assert.match(panel, /Page not found/); assert.match(panel, /href="\/"[^>]*>.*Back to the portal/); assert.match(panel, /<svg/, "a Phosphor icon");
  for (const file of ["src/app/not-found.tsx", "src/app/(app)/not-found.tsx"]) assert.match(await readFile(file, "utf8"), /NotFoundPanel/, file);
  const detail = await readFile("src/components/cv-review-detail.tsx", "utf8");
  assert.match(detail, /<dd><NavLink className="player-link" href=\{`\/players\/\$\{id\}`\}>Open Player Detail/); assert.doesNotMatch(detail, /hasContact/);
  assert.doesNotMatch(await readFile("src/app/(app)/not-found.tsx", "utf8"), /player/i, "generic copy");
});

test("4: the queue stacks as cards on phones, search gets its own row, and one page has no pager", () => {
  const rows: CvQueueRow[] = [{ contactId: "c1", playerName: "Ann", source: "own", status: "own_check", hasFile: true, reviewUrl: null, updatedAt: "2026-11-10T10:00:00.000Z" }];
  const render = (pages: number) => renderToStaticMarkup(createElement(RecordDataTable<CvQueueRow>, { label: "CV review queue", columns: cvQueueColumns(NOW), rows, rowKey: row => row.contactId, stackOnMobile: true,
    onSearchChange: () => undefined, page: 1, pages, total: 1, onPageChange: () => undefined, pageSize: 25, onPageSizeChange: () => undefined }));
  const one = render(1);
  assert.match(one, /class="ds-data-table ds-data-table--stack"/);
  assert.match(one, /<ul class="ds-table-cards"[^>]*><li class="ds-table-card"><dl><div><dt>Player name<\/dt><dd><a[^>]*>Ann<\/a>/);
  assert.match(one, /<table class="ds-record-table">/, "the table is still there above 640px");
  assert.doesNotMatch(one, /ds-table-pagination/, "one page, no pager");
  assert.match(render(2), /ds-table-pagination/);
});

test("5: an own CV with no events at all gets one derived First upload entry at created_at; reading writes nothing", async () => {
  assert.equal(cvNeedsUploadEntry({ source: "own", file_key: "cv/c1/a.pdf" }, 0), true);
  assert.equal(cvNeedsUploadEntry({ source: "own", file_key: "cv/c1/a.pdf" }, 1), false);
  assert.equal(cvNeedsUploadEntry({ source: "own", file_key: "cv/c1/a.pdf" }, 2), false, "only with no events");
  assert.equal(cvNeedsUploadEntry({ source: "generated", file_key: null }, 0), false);
  const { proxy, database } = await openPortalDb();
  try {
    const at = "2026-11-01T09:00:00.000Z";
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('c-old','a1','Old','own','own_check','cv/c-old/x.pdf','my-cv.pdf',?,?)").bind(at, at).run();
    const count = async () => (await database.prepare("SELECT (SELECT COUNT(*) FROM player_cvs) + (SELECT COUNT(*) FROM player_cv_events) AS n").first<{ n: number }>())!.n;
    const before = await count();
    const review = await readCvReview(database, "c-old");
    assert.equal(review?.history.length, 1);
    assert.equal(review?.history[0].at, at);
    const [item] = cvHistoryItems(review!.history, NOW);
    assert.equal(item.title, "First upload");
    assert.equal(await count(), before, "no row written by viewing");
  } finally { await proxy.dispose(); }
});

test("6: the Fail-the-check modal shows helper text and reason chips that fill the editable note; an empty note cannot be sent", async () => {
  assert.match(CV_FAIL_HELP, /Say what should change/);
  assert.ok(CV_FAIL_REASONS.length >= 2 && CV_FAIL_REASONS.length <= 3);
  const chips = renderToStaticMarkup(createElement(SuggestionChips, { label: "Common reasons", suggestions: CV_FAIL_REASONS, onPick: () => undefined }));
  assert.equal(chips.match(/<button type="button" class="ds-chip"/g)?.length, CV_FAIL_REASONS.length);
  assert.match(chips, /title="The file is not a CV\.[^"]*"[^>]*>Not a CV<\/button>/, "a short label for the full sentence");
  assert.doesNotMatch(chips, /aria-pressed/);
  const [notCv, blurry] = CV_FAIL_REASONS.map(item => item.text);
  assert.equal(applySuggestion("", notCv, CV_FAIL_REASONS), notCv, "empty: filled");
  assert.equal(applySuggestion(notCv, blurry, CV_FAIL_REASONS), blurry, "still a chip's text: replaced");
  assert.equal(applySuggestion("Hi Ann.  ", blurry, CV_FAIL_REASONS), `Hi Ann.\n${blurry}`, "typed text kept, chip appended on a new line");
  // Radix renders the modal in a portal, which static markup leaves out, so the wiring is checked in the source.
  const modal = await readFile("../shared/design-system/src/components/modal.tsx", "utf8");
  assert.match(modal, /\{help && <p id=\{`\$\{id\}-help`\} className="ds-reason-help">/, "visible help, not only a placeholder");
  assert.match(modal, /<SuggestionChips[^>]*onPick=\{text => \{ setReason\(current => applySuggestion\(current, text, suggestions\)\.slice\(0, maxLength\)\); field\.current\?\.focus\(\); \}\}/, "a chip fills or appends, then focuses the field for editing");
  assert.match(modal, /disabled=\{!reason\.trim\(\)\}/, "an empty note cannot be sent");
  assert.match(await readFile("src/components/cv-review-detail.tsx", "utf8"), /help=\{CV_FAIL_HELP\} suggestions=\{CV_FAIL_REASONS\}/);
});

test("7: Next step comes before the CV details, and the result alerts sit under the actions", async () => {
  const source = await readFile("src/components/cv-review-detail.tsx", "utf8");
  // Issue #695: the first card is titled Next step, or Generate & Upload CV when the page offers the CV Generator link and the upload; the CV card is now CV & Versions.
  const next = source.indexOf('"Next step"'), info = source.indexOf("CV &amp; Versions</h2>"), history = source.indexOf(">History<");
  assert.ok(next > 0 && next < info && info < history, "Next step, then CV & Versions, then History");
  const actions = source.lastIndexOf("cv-card__actions", source.indexOf("{(error || notice) &&"));
  assert.ok(actions > next && actions < source.indexOf("{(error || notice) &&"), "the alerts follow the buttons");
});

test("8: the player badge for own_check reads We're checking your CV; the admin label is unchanged", () => {
  assert.equal(CV_PLAYER_LABEL.own_check, "We're checking your CV");
  assert.equal(CV_STATUS_LABEL.own_check, "Own CV check");
});

test("9: one primary button when ready; Previous version in the PDF row; the form is the portal form; no sample image", async () => {
  const cardSource = await readFile("src/components/cv-card.tsx", "utf8");
  assert.doesNotMatch(cardSource, /cv-sample|<img/);
  await assert.rejects(access("public/cv-sample-placeholder.svg"), "the placeholder file is gone");
  const ready = card(own("ready_for_player"));
  assert.equal(ready.match(/btn-primary/g)?.length, 1, "only Approve is primary");
  assert.match(ready, /btn-primary[^>]*>[\s\S]*?Approve/);
  assert.ok(ready.indexOf("Open my CV") < ready.indexOf("btn-primary"), "the PDF comes first in reading order");
  const revising = card(own("revision_requested", { source: "generated" }));
  assert.match(revising, /<div class="cv-card__pdf">/, "the PDF shows as a first-page thumbnail (drawn in the browser)");
  assert.match(cardSource, /<CvPdfThumbnail src=\{FILE_ROUTE\} label=\{status === "own_check" \? "The CV you uploaded" : "Previous version"\} onOpen=\{openPdf\} \/>/);
  assert.doesNotMatch(card(own("revision_requested", { hasFile: false })), /cv-card__pdf/);
  assert.match(revising, /^<div class="cv-card--player"><section class="form-card cv-card__main">/, "the player's CV: one card (issue #171)");
  assert.doesNotMatch(revising, /ds-progress-disclosure|CV progress|progress-steps/, "issue #368: no CV progress in the card; the journey tracker shows it");
  assert.doesNotMatch(revising, /Open the PDF you last had/);
  // Issue #164: Create CV with us is the portal form, so no GHL form link and no frame.
  const form = card(own("form_sent", { hasFile: false, source: "generated" }));
  assert.doesNotMatch(form, /forms\.example\.test|<iframe|target="_blank"/);
  assert.match(form, /Loading your CV form/);
  for (const status of ["not_started", "own_failed"] as const) assert.doesNotMatch(card(status === "not_started" ? null : own(status)), /<img|cv-sample/);
});

test("10: icons only through the design system; no inline SVG in the changed files", async () => {
  for (const file of ["src/components/cv-card.tsx", "src/components/cv-review-detail.tsx", "src/components/cv-review-page.tsx", "src/app/not-found.tsx", "src/app/(app)/not-found.tsx"]) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /<svg|lucide|heroicons|@phosphor-icons/, file);
  }
});


test("the opened-PDF helpers: one key per contact and upload; a middle click counts, a right click does not; blocked storage is not an error", () => {
  assert.equal(cvOpenedKey("c1", "2026-11-10T10:00:00.000Z"), "fxp:cv-opened:c1:2026-11-10T10:00:00.000Z");
  let opened = 0;
  const props = openPdfProps(() => { opened += 1; });
  props.onClick(); props.onAuxClick({ button: 1 }); props.onAuxClick({ button: 2 });
  assert.equal(opened, 2); assert.equal(props.target, "_blank");
  assert.equal(wasCvOpened("k"), false, "no sessionStorage here: reads false");
  assert.doesNotThrow(() => markCvOpened("k"));
});

test("the not-found title: root not-found exports it; /players/[id] and /cv-review/[id] set it through generateMetadata when the record is missing", async () => {
  assert.equal(NOT_FOUND_TITLE, "Page not found · FUTXPERFORM Portal");
  assert.match(await readFile("src/app/not-found.tsx", "utf8"), /export const metadata: Metadata = notFoundMetadata;/);
  assert.doesNotMatch(await readFile("src/app/(app)/not-found.tsx", "utf8"), /metadata/, "Next ignores metadata in a nested not-found");
  const players = await readFile("src/app/(app)/players/[id]/page.tsx", "utf8"), cvReview = await readFile("src/app/(app)/cv-review/[id]/page.tsx", "utf8");
  assert.match(players, /export async function generateMetadata[\s\S]*return !detail && !failure \? notFoundMetadata : \{\};/, "missing player, not a GHL failure");
  assert.match(players, /const loadDetail = cache\(/, "one read shared with the page");
  // Issue #488: a player contact with no CV record is not missing: it shows Attach approved CV.
  assert.match(cvReview, /export async function generateMetadata[\s\S]*return \(await loadReview\(id\)\) \|\| \(await loadAttach\(id\)\) \? \{\} : notFoundMetadata;/);
  assert.match(cvReview, /const loadReview = cache\(/);
  assert.match(cvReview, /const loadAttach = cache\(/);
});

test("Approve relocks when a new PDF arrives without a remount: opened only for the key it was opened under", () => {
  const before = cvOpenedKey("c1", "2026-11-10T10:00:00.000Z"), after = cvOpenedKey("c1", "2026-11-11T09:00:00.000Z");
  const openedFor = before; // the admin opened the first PDF
  assert.equal(cvOpenedFor(openedFor, before), true);
  assert.equal(cvOpenedFor(openedFor, after), false, "new props (updatedAt) lock it again");
  assert.equal(cvOpenedFor(null, before), false);
});

test("Fail modal reads help, then chips, then the note; the derived First upload is neutral", async () => {
  const modal = await readFile("../shared/design-system/src/components/modal.tsx", "utf8");
  const help = modal.indexOf("ds-reason-help"), chips = modal.indexOf("<SuggestionChips"), field = modal.indexOf("<TextareaField ref={field}");
  assert.ok(help < chips && chips < field);
  const [item] = cvHistoryItems([{ id: "first-upload", from: "not_started", to: "own_check", note: null, actorName: null, at: "2026-11-01T09:00:00.000Z", firstUpload: true }], NOW);
  assert.equal(item.tone, "neutral");
});


test("a PDF key change while the Approve dialog is open closes it, and its confirm is guarded (Sol P2, final QA)", async () => {
  const source = await readFile("src/components/cv-review-detail.tsx", "utf8");
  assert.match(source, /\{dialog === "approve" && !approveBlock && <ConfirmModal/, "not rendered once Approve is blocked again");
  assert.match(source, /onConfirm=\{\(\) => \{ if \(approveBlock\) \{ closeDialog\(\); return; \} if \(flag && !heightChecked\) return; void decide\(\{ to: "approved", \.\.\.\(flag \? \{ heightChecked: true \} : \{\}\) \}/, "confirm checks the lock first, then the height tick (issue #360)");
  assert.match(source, /useEffect\(\(\) => \{ if \(approveBlock\) setDialog\(current => \(current === "approve" \? null : current\)\); \}, \[approveBlock\]\);/, "the dialog state closes");
  const opened = cvOpenedKey("c1", "2026-11-10T10:00:00.000Z"), relocked = cvApproveBlock(true, cvOpenedFor(opened, cvOpenedKey("c1", "2026-11-11T08:00:00.000Z")));
  assert.match(relocked, /Open the PDF first/, "a new upload while the dialog is open blocks the approve");
});

test("the CV PDF modal copies an approved CV's partner page (version = times approved), else the admins' file route", async () => {
  const { cvCopyLink } = await import("../src/components/cv-review-detail");
  const approved = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i), from: "ready_for_player", to: "approved", note: null, actorName: null, at: "" })) as never;
  assert.equal(cvCopyLink({ contactId: "c 1", status: "approved", history: approved(2) }), "/cv/0002/c%201", "plan 0113: the partner page");
  assert.equal(cvCopyLink({ contactId: "c1", status: "approved", history: [] }), "/cv/0001/c1");
  assert.equal(cvCopyLink({ contactId: "c1", status: "own_check", history: [] }), "/api/cv-review/c1/file");
});

test("CV form (issue #182): the photo upload has one label, and the form's rows use the player shell tokens", async () => {
  const source = await readFile(new URL("../src/components/cv-answers-form.tsx", import.meta.url), "utf8");
  assert.ok(!/<FormField label="Photo"/.test(source), "no FormField wrapper around the photo drop zone");
  assert.match(source, /<UploadDropzone id="cv-photo" label="Photo \*"/);
  const html = renderToStaticMarkup(createElement(UploadDropzone, { id: "cv-photo", label: "Photo *", value: [], help: "A clear photo of you." }));
  assert.equal((html.match(/<label/g) ?? []).length, 1, "exactly one visible label");
  assert.match(html, /<label[^>]*for="cv-photo"[^>]*>Photo \*<\/label>/);
  assert.match(html, /aria-label="Choose file for Photo"/);
  const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-player-shell \.cv-form__row\{gap:var\(--space-2\);border-bottom-color:var\(--line\)\}/);
  assert.match(css, /\.ds-player-shell \.cv-form__photo \.ds-media__tile\{border-radius:var\(--inner-radius\)\}/);
});
