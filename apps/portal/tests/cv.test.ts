import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CvDropzone } from "../src/components/cv-card";
import { CV_MESSAGES, CV_STATUS_LABEL, CV_STORED_STATUSES, canMoveCv, checkCvFile, cvAdminMoveSchema, cvDecisionSchema, cvFormAddress, cvFormPrefilled, cvNeedsAdmin, cvNoFileNotice, cvReviewUrl } from "../src/lib/cv";
import type { CvActor, CvStatus, CvStoredStatus } from "../src/lib/cv";
import { CV_FAILED_SUBJECT, CV_READY_SUBJECT, cvTabLink, cvFailedMail, cvReadyMail } from "../src/lib/cv-mail";

/* Plan 0075: the pure rules. Every (actor, from, to) is checked against the plan's table, so a move added by accident fails here. */
/* Issue #164: the player sends the form (form_sent to for_review). A portal CV is resent by the player from For Revision; a legacy CV keeps the admin's For Review move and PDF resend.
 * Issue #653: an admin no longer approves a portal CV from For Review; its approval comes after the upload, from the player. A legacy CV keeps it. */
const ALLOWED: Record<"legacy" | "portal", Record<CvActor, [CvStatus, CvStoredStatus][]>> = {
  legacy: {
    player: [["not_started", "form_sent"], ["own_failed", "form_sent"], ["form_sent", "for_review"], ["ready_for_player", "approved"], ["ready_for_player", "revision_requested"]],
    admin: [["own_check", "approved"], ["own_check", "own_failed"], ["form_sent", "for_review"], ["for_review", "approved"], ["for_review", "revision_requested"], ["for_review", "ready_for_player"], ["revision_requested", "ready_for_player"]],
  },
  portal: {
    // Issue #654: the player cannot move a portal CV out of For Revision; only the admin's upload does.
    player: [["not_started", "form_sent"], ["own_failed", "form_sent"], ["form_sent", "for_review"], ["ready_for_player", "approved"], ["ready_for_player", "revision_requested"]],
    admin: [["own_check", "approved"], ["own_check", "own_failed"], ["for_review", "revision_requested"], ["for_review", "ready_for_player"], ["revision_requested", "ready_for_player"]],
  },
};
const pdfBytes = new TextEncoder().encode("%PDF-1.7 sample");
const pdf = (name = "cv.pdf", type = "application/pdf", bytes: Uint8Array = pdfBytes) => new File([bytes.slice()], name, { type });

test("the moves are exactly the plan's table, by actor; an approved CV has no next move", () => {
  for (const kind of ["legacy", "portal"] as const) for (const actor of ["player", "admin"] as const) for (const from of Object.keys(CV_STATUS_LABEL) as CvStatus[]) for (const to of CV_STORED_STATUSES) {
    assert.equal(canMoveCv(actor, from, to, kind === "portal"), ALLOWED[kind][actor].some(([a, b]) => a === from && b === to), `${kind} ${actor}: ${from} to ${to}`);
  }
  assert.equal(canMoveCv("player", "own_check", "approved"), false, "a player cannot pass their own check");
  assert.equal(canMoveCv("admin", "ready_for_player", "approved"), false, "an admin cannot approve for a player");
});

test("eight statuses, seven stored; the migration's CHECK lists the seven, and events may start from not_started", () => {
  assert.equal(Object.keys(CV_STATUS_LABEL).length, 8);
  assert.equal(CV_STORED_STATUSES.length, 7);
  const sql = readFileSync(resolve("migrations/0022_player_cvs.sql"), "utf8");
  const stored = CV_STORED_STATUSES.map(status => `'${status}'`).join(", ");
  assert.ok(sql.includes(`status IN (${stored})`), "player_cvs");
  assert.ok(sql.includes(`to_status IN (${stored})`), "events: to");
  assert.ok(sql.includes(`from_status IN ('not_started', ${stored})`), "events: from");
});

test("the queue's default view is the statuses waiting on an admin", () => {
  assert.deepEqual((Object.keys(CV_STATUS_LABEL) as CvStatus[]).filter(status => cvNeedsAdmin(status)), ["own_check", "form_sent", "for_review", "revision_requested"]);
  assert.deepEqual((Object.keys(CV_STATUS_LABEL) as CvStatus[]).filter(status => cvNeedsAdmin(status, true)), ["own_check", "for_review", "revision_requested"], "issue #164: a portal CV in form_sent is the player's turn; issue #654: one in revision_requested waits on the admin's upload");
});

test("checkCvFile: PDF only, by name, type and first bytes", async () => {
  assert.deepEqual(await checkCvFile(pdf()), { ok: true });
  assert.deepEqual(await checkCvFile(pdf("CV.PDF")), { ok: true });
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(await checkCvFile(pdf("renamed.pdf", "application/pdf", png)), { ok: false, status: 415, message: CV_MESSAGES.content }, "a renamed image");
  assert.deepEqual(await checkCvFile(pdf("cv.png", "image/png", png)), { ok: false, status: 415, message: CV_MESSAGES.type }, "a PNG");
  assert.deepEqual(await checkCvFile(pdf("cv.docx", "application/pdf")), { ok: false, status: 415, message: CV_MESSAGES.type }, "wrong name");
  assert.deepEqual(await checkCvFile(pdf("cv.pdf", "application/pdf", new Uint8Array())), { ok: false, status: 400, message: CV_MESSAGES.empty }, "empty");
  const large = { name: "cv.pdf", type: "application/pdf", size: 10 * 1024 * 1024 + 1, slice: () => new Blob([pdfBytes]) };
  assert.deepEqual(await checkCvFile(large), { ok: false, status: 413, message: CV_MESSAGES.tooLarge }, "over 10 MB");
});

test("the PDF upload box asks for a PDF, not an image, and both CV screens use it with their notices under the button", () => {
  // tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
  Object.assign(globalThis, { React });
  const markup = renderToStaticMarkup(createElement(CvDropzone, { id: "cv", label: "Your CV (PDF)", files: [], onFiles: () => undefined, onRefused: () => undefined }));
  assert.match(markup, /Drag your PDF here, or choose a file/);
  assert.match(markup, /One PDF file, up to 10 MB\./);
  assert.doesNotMatch(markup, /image/i);
  const chosen = renderToStaticMarkup(createElement(CvDropzone, { id: "cv", label: "Your CV (PDF)", files: [pdf("good-cv.pdf")], onFiles: () => undefined, onRefused: () => undefined }));
  assert.equal(chosen.match(/>good-cv\.pdf</g)?.length, 1, "Bug 4: a chosen PDF's name shows once");
  assert.match(chosen, /class="file-size"/);
  assert.doesNotMatch(readFileSync(resolve("src/components/pay-form.tsx"), "utf8"), /singleFileName/, "the receipt box does not change");
  const under = (path: string, field: string, button: string) => {
    const source = readFileSync(resolve(path), "utf8"), at = source.indexOf(field), buttonAt = source.indexOf(button, at), alertAt = source.indexOf("{error && <Alert", at);
    assert.ok(at >= 0 && at < buttonAt && buttonAt < alertAt, `${path}: the box, then the button, then the notice`);
    assert.doesNotMatch(source, /<UploadDropzone(?![^>]*onReject)/, `${path}: no box keeps a refusal to itself`);
  };
  under("src/components/cv-review-detail.tsx", '<CvDropzone id="cv-review-file"', "Upload PDF</Button>");
});

test("Upload with no file keeps the reason the last file was refused, and is general only when there is none", () => {
  assert.equal(cvNoFileNotice(CV_MESSAGES.tooLarge, CV_MESSAGES.missing), CV_MESSAGES.tooLarge);
  assert.equal(cvNoFileNotice("", CV_MESSAGES.missing), CV_MESSAGES.missing);
});

test("CV_FORM_URL: https only, http on a local run only, anything else counts as unset, and there is no default", () => {
  assert.equal(cvFormAddress("https://forms.example.test/cv", "production"), "https://forms.example.test/cv");
  assert.equal(cvFormAddress("http://forms.example.test/cv", "production"), "");
  assert.equal(cvFormAddress("http://forms.example.test/cv", "staging"), "");
  assert.equal(cvFormAddress("http://127.0.0.1:4599/cv-form", "local"), "http://127.0.0.1:4599/cv-form");
  for (const value of [undefined, "", "javascript:alert(1)", "not a url"]) assert.equal(cvFormAddress(value, "local"), "");
  assert.doesNotMatch(readFileSync(resolve("src/lib/cv.ts"), "utf8").replace(/admin editor/g, ""), /admin-cv-generator/, "the admin editor is not in the code");
});

test("the schemas: a revision and a failed check need a note of at most 2,000 characters; a pasted link must be a web address; nothing can name a contact", () => {
  const pdfRef = "0123456789abcdef";
  assert.equal(cvDecisionSchema.safeParse({ action: "approve", pdfRef }).success, true);
  assert.equal(cvDecisionSchema.safeParse({ action: "approve" }).success, false, "issue #164: the decision names the PDF shown");
  assert.equal(cvDecisionSchema.safeParse({ action: "approve", pdfRef: "xyz" }).success, false);
  assert.equal(cvDecisionSchema.safeParse({ action: "revise", pdfRef }).success, false, "Request changes needs a note");
  assert.equal(cvDecisionSchema.safeParse({ action: "revise", note: "   ", pdfRef }).success, false);
  assert.equal(cvDecisionSchema.safeParse({ action: "revise", note: "x".repeat(2001), pdfRef }).success, false);
  assert.equal(cvDecisionSchema.safeParse({ action: "revise", note: "x".repeat(2000), pdfRef }).success, true);
  assert.equal(cvDecisionSchema.safeParse({ action: "approve", pdfRef, contactId: "other" }).success, false);
  assert.equal(cvAdminMoveSchema.safeParse({ to: "own_failed" }).success, false);
  assert.equal(cvAdminMoveSchema.safeParse({ to: "ready_for_player" }).success, false, "that move needs the PDF");
  assert.equal(cvReviewUrl(undefined), ""); assert.equal(cvReviewUrl("  "), "");
  assert.equal(cvReviewUrl("https://example.test/editor"), "https://example.test/editor");
  assert.equal(cvReviewUrl("not a link"), undefined); assert.equal(cvReviewUrl("javascript:alert(1)"), undefined);
});

test("the emails link to the CV Upload tab (plan 0091) on APP_URL and never carry a note", () => {
  const input = { to: "ana@example.test", firstName: "<b>Ana</b>", baseUrl: "https://portal.example.test" };
  assert.equal(cvTabLink(input.baseUrl), "https://portal.example.test/player/home?step=cv");
  assert.equal(cvReadyMail({ ...input, firstName: "Ana" }).subject, "Ana, your CV is ready to check", "issue #337, design 19");
  assert.equal(cvReadyMail({ ...input, firstName: "" }).subject, CV_READY_SUBJECT);
  for (const [mail, subject] of [[cvReadyMail(input), `<b>Ana</b>, your CV is ready to check`], [cvFailedMail(input), CV_FAILED_SUBJECT]] as const) {
    assert.equal(mail.subject, subject);
    assert.ok(mail.html.includes("https://portal.example.test/player/home?step=cv")); assert.ok(mail.text.includes("https://portal.example.test/player/home?step=cv"));
    assert.doesNotMatch(mail.html, /<b>Ana/, "the name is escaped");
  }
});

test("the CV form opens prefilled from the player's contact: GHL query keys, empty values left out, the date as YYYY-MM-DD; no form stays no form", () => {
  const url = new URL(cvFormPrefilled("https://forms.example.test/cv?x=1", { firstName: "Ann", lastName: " Lee ", email: "ann@example.test", phone: "", dateOfBirth: "2008-03-14T00:00:00.000Z" }));
  assert.equal(url.origin + url.pathname, "https://forms.example.test/cv");
  assert.deepEqual(Object.fromEntries(url.searchParams), { x: "1", first_name: "Ann", last_name: "Lee", email: "ann@example.test", date_of_birth: "2008-03-14" });
  assert.equal(cvFormPrefilled("", { firstName: "Ann" }), "");
  assert.equal(new URL(cvFormPrefilled("https://forms.example.test/cv", { dateOfBirth: "not a date" })).search, "");
});
