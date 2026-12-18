import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup as renderBare } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CvCard } from "../src/components/cv-card";
import { CvReviewDetail } from "../src/components/cv-review-detail";
import { CV_RULES, CV_STORED_STATUSES, cvActions, cvAwaitsPlayer, cvCan, cvFormStatuses, cvNeedsAdmin, cvRevisionBy, cvRule } from "../src/lib/cv";
import type { CvAction, CvActor, CvFlow, CvNoticeKind, CvReview, CvStatus, CvStoredStatus, PlayerCv } from "../src/lib/cv";
import { CV_REVISION_ASKED_STEPS_TEXT, CV_REVISION_STEPS_TEXT, CV_STEPS_TEXT, cvReviewActions } from "../src/lib/cv-review-actions";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { CvError } from "../src/server/cv";
import { issueGeneratorToken } from "../src/server/cv-generator";
import { CV_NOTICES } from "../src/server/cv-notices";
import { isOpen } from "../src/server/cv-answers";
import { openPortalDb } from "./portal-db";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #653: the CV lifecycle is one table (`CV_RULES`, keyed by status, actor and action, with the flow it is for). These tests pin the table row by row, so a rule added or changed by
 * accident fails here, and check that everything derived from it (the review page's actions, the player's card, the generator token gate, the form-open check) follows it.
 */
const STATUSES: CvStatus[] = ["not_started", "own_check", "own_failed", "form_sent", "for_review", "ready_for_player", "revision_requested", "approved"];
const FLOWS: CvFlow[] = ["portal", "legacy"];
const ACTORS: CvActor[] = ["player", "admin"];
const ACTIONS: CvAction[] = ["start_form", "send_to_team", "approve", "ask_change", "request_changes", "fail_check", "mark_for_review", "upload", "replace", "open_generator", "regenerate"];

/** Every allowed (actor, status, action) with the flows it is for and where it moves the CV (`-` for an action that moves nothing). */
const EXPECTED: [CvActor, CvStatus, CvAction, CvFlow[], CvStoredStatus | "-"][] = [
  ["player", "not_started", "start_form", ["portal", "legacy"], "form_sent"],
  ["player", "own_failed", "start_form", ["portal", "legacy"], "form_sent"],
  ["player", "form_sent", "send_to_team", ["portal", "legacy"], "for_review"],
  ["player", "ready_for_player", "approve", ["portal", "legacy"], "approved"],
  ["player", "ready_for_player", "ask_change", ["portal", "legacy"], "revision_requested"],
  ["admin", "own_check", "approve", ["portal", "legacy"], "approved"],
  ["admin", "own_check", "fail_check", ["portal", "legacy"], "own_failed"],
  ["admin", "form_sent", "mark_for_review", ["legacy"], "for_review"],
  ["admin", "for_review", "approve", ["legacy"], "approved"],
  ["admin", "for_review", "open_generator", ["portal"], "-"],
  ["admin", "for_review", "upload", ["portal", "legacy"], "ready_for_player"],
  ["admin", "for_review", "request_changes", ["portal", "legacy"], "revision_requested"],
  // Issue #654: a change request is a note. For Revision has the generator (portal) and the upload, for both kinds of CV; the player has no move out of it.
  ["admin", "revision_requested", "open_generator", ["portal"], "-"],
  ["admin", "revision_requested", "upload", ["portal", "legacy"], "ready_for_player"],
  ["admin", "for_review", "regenerate", ["portal"], "-"],
  ["admin", "approved", "regenerate", ["portal"], "-"],
  ["admin", "approved", "replace", ["portal", "legacy"], "-"],
];

test("the table is exactly the lifecycle: every allowed (actor, status, action) and no other, per flow", () => {
  assert.deepEqual(CV_RULES.map(rule => [rule.actor, rule.from, rule.action, [...rule.flows], rule.to ?? "-"]), EXPECTED);
  for (const actor of ACTORS) for (const from of STATUSES) for (const action of ACTIONS) for (const flow of FLOWS) {
    const allowed = EXPECTED.some(([a, f, x, flows]) => a === actor && f === from && x === action && flows.includes(flow));
    assert.equal(cvCan(actor, from, flow, action), allowed, `${flow} ${actor} ${from} ${action}`);
    assert.equal(cvRule(actor, from, action, flow) !== undefined, allowed);
  }
  assert.equal(new Set(CV_RULES.map(rule => `${rule.actor}|${rule.from}|${rule.action}`)).size, CV_RULES.length, "one row per (status, actor, action)");
});

test("a portal CV is never approved by an admin from For Review; it is approved after the upload, by the player (issue #653)", () => {
  assert.equal(cvCan("admin", "for_review", "portal", "approve"), false);
  assert.equal(cvCan("admin", "for_review", "legacy", "approve"), true, "an older GHL-form CV keeps its direct approval");
  assert.equal(cvCan("admin", "for_review", "portal", "upload"), true);
  assert.equal(cvCan("player", "ready_for_player", "portal", "approve"), true);
  for (const status of STATUSES) assert.equal(cvCan("admin", status, "portal", "approve"), status === "own_check", `admin approves a portal CV only at the own-CV quick check, not in ${status}`);
});

test("actions per status and flow, in the table's order", () => {
  const admin = (status: CvStatus, flow: CvFlow) => cvActions("admin", status, flow), player = (status: CvStatus, flow: CvFlow) => cvActions("player", status, flow);
  assert.deepEqual(admin("for_review", "portal"), ["open_generator", "upload", "request_changes", "regenerate"], "generator first, then the upload, above every other action");
  assert.deepEqual(admin("for_review", "legacy"), ["approve", "upload", "request_changes"]);
  assert.deepEqual(admin("revision_requested", "portal"), ["open_generator", "upload"], "issue #654: the note, then the generator, then the upload");
  assert.deepEqual(admin("revision_requested", "legacy"), ["upload"]);
  assert.deepEqual(admin("form_sent", "portal"), []);
  assert.deepEqual(admin("form_sent", "legacy"), ["mark_for_review"]);
  assert.deepEqual(admin("approved", "portal"), ["regenerate", "replace"]);
  assert.deepEqual(admin("ready_for_player", "portal"), []);
  assert.deepEqual(player("ready_for_player", "portal"), ["approve", "ask_change"]);
  assert.deepEqual(player("revision_requested", "portal"), [], "issue #654: the player cannot edit or resend a portal CV in For Revision");
  assert.deepEqual(player("revision_requested", "legacy"), []);
  assert.deepEqual(player("for_review", "portal"), []);
  assert.deepEqual(player("approved", "portal"), []);
});

test("every row's side effects are named in the table: uploads and replacements carry a file, a notice and an email; every notice has words", () => {
  for (const rule of CV_RULES) {
    assert.equal(Boolean(rule.file), rule.action === "upload" || rule.action === "replace", `${rule.action}: only the actions that take the admin's PDF carry a file`);
    if (rule.file) { assert.ok(rule.playerNotice && rule.mail, `${rule.from} ${rule.action}: an uploaded PDF tells the player in-app and by email`); }
    for (const kind of [rule.playerNotice, rule.adminNotice].filter((kind): kind is CvNoticeKind => Boolean(kind))) assert.ok(CV_NOTICES[kind].title, `${kind} has words`);
  }
  assert.deepEqual(CV_RULES.filter(rule => rule.action === "upload").map(rule => [rule.from, rule.playerNotice, rule.mail]), [["for_review", "cv_ready", "cv_ready"], ["revision_requested", "cv_revised", "cv_ready"]], "'ready' from For Review, 'revised' after a revision, the same email (it names no form)");
  assert.equal(cvRule("admin", "approved", "replace", "portal")?.playerNotice, "cv_updated");
  assert.equal(cvRule("player", "ready_for_player", "ask_change", "portal")?.adminNotice, "cv_change_request");
});

test("which statuses wait on an admin, and where the player's form is open, follow the table", () => {
  for (const flow of FLOWS) for (const status of STATUSES) {
    assert.equal(cvNeedsAdmin(status, flow === "portal"), CV_RULES.some(rule => rule.actor === "admin" && rule.from === status && rule.to !== null && rule.flows.includes(flow)), `${flow} ${status}`);
  }
  for (const status of STATUSES) assert.equal(isOpen(status === "not_started" ? undefined : status), status === "not_started" || cvFormStatuses().includes(status as CvStoredStatus), `form open in ${status}`);
  assert.deepEqual([...cvFormStatuses()], ["own_failed", "form_sent"], "issue #654: the form is not open in For Revision, in either flow");
});

const review = (status: CvStoredStatus, extra: Partial<CvReview> = {}): CvReview => ({ contactId: "c1", playerName: "Ann Example", source: "generated", status, hasFile: true, reviewUrl: null, updatedAt: "2026-12-18T10:00:00.000Z", fileName: "cv.pdf", approvedAt: null, history: [], ...extra });
const portalReview = (status: CvStoredStatus, extra: Partial<CvReview> = {}) => review(status, { portalFlow: true, answers: { ...emptyCvAnswers(), name: "Ann Example", photoFileId: "0123456789abcdef0123456789abcdef.jpg" }, submissionId: "sub-1", ...extra });
const input = (status: CvStatus, portal: boolean, extra: Partial<Parameters<typeof cvReviewActions>[0]> = {}) => ({ status, portal, hasFile: true, hasAnswers: portal, ...extra });

test("the review page's actions per status and flow come from the table", () => {
  const steps = cvReviewActions(input("for_review", true));
  assert.deepEqual([steps.steps, steps.generator, steps.upload, steps.approve, steps.requestChanges, steps.openPdf, steps.regenerate], [true, true, true, false, true, false, true]);
  assert.equal(steps.text, CV_STEPS_TEXT);
  assert.match(CV_STEPS_TEXT, /Open the generator, download the PDF, upload it here/);
  const legacy = cvReviewActions(input("for_review", false));
  assert.deepEqual([legacy.steps, legacy.generator, legacy.upload, legacy.approve, legacy.requestChanges, legacy.openPdf, legacy.regenerate], [false, false, true, true, true, true, false], "a legacy CV keeps today's actions");
  assert.equal(legacy.uploadText, "Upload the prepared PDF. The player is emailed.");
  assert.match(legacy.text, /^Open the generated FXP CV, check it for accuracy/);
  const revised = cvReviewActions(input("revision_requested", false));
  assert.deepEqual([revised.upload, revised.steps, revised.approve], [true, false, false]);
  assert.match(revised.uploadText, /The change request is shown above/);
  const revision = cvReviewActions(input("revision_requested", true));
  assert.deepEqual([revision.upload, revision.generator, revision.steps, revision.approve, revision.requestChanges], [true, true, true, false, false], "issue #654: a portal CV in For Revision has the generator and the upload as steps");
  assert.equal(revision.text, CV_REVISION_STEPS_TEXT);
  assert.equal(cvReviewActions(input("revision_requested", true, { revisionBy: "player" })).text, CV_REVISION_STEPS_TEXT, "the player asked: the team makes the change");
  assert.equal(cvReviewActions(input("revision_requested", true, { revisionBy: "admin" })).text, CV_REVISION_ASKED_STEPS_TEXT, "the admin asked: the player replies in Messages first");
  assert.match(CV_REVISION_ASKED_STEPS_TEXT, /The player replies in Messages/);
  const ownCheck = cvReviewActions(input("own_check", false));
  assert.deepEqual([ownCheck.approve, ownCheck.failCheck, ownCheck.openPdf, ownCheck.requestChanges], [true, true, true, false]);
  assert.equal(cvReviewActions(input("own_check", false, { hasFile: false })).text, "The player has no PDF on file yet.");
  const form = cvReviewActions(input("form_sent", false));
  assert.deepEqual([form.markForReview, form.upload], [true, false]);
  assert.equal(cvReviewActions(input("approved", true)).regenerate, true);
  assert.equal(cvReviewActions(input("approved", true, { hasAnswers: false })).regenerate, false, "no answers, nothing to regenerate from");
  // A CV in For Review is checked against its PDF: none on file, no approval and no change request (the upload still shows), as before #653.
  for (const portal of [false, true]) {
    const bare = cvReviewActions(input("for_review", portal, { hasFile: false }));
    assert.deepEqual([bare.approve, bare.requestChanges, bare.openPdf, bare.upload], [false, false, false, true], `no PDF, ${portal ? "portal" : "legacy"}`);
  }
  assert.equal(cvReviewActions(input("for_review", false, { hasFile: false })).text, "", "and no next-step line about checking a PDF");
  assert.equal(cvReviewActions(input("ready_for_player", true)).text, "Waiting on the player: they approve it or ask for a change.");
});

const renderPage = (node: ReactElement) => renderBare(h(AppRouterContext.Provider, { value: {} as never }, node));
const page = (value: CvReview, generatorUrl = "https://generator.example.test/") => renderPage(h(CvReviewDetail, { review: value, now: Date.parse("2026-12-18T12:00:00.000Z"), generatorUrl }));
const at = (html: string, text: string) => { const index = html.indexOf(text); assert.notEqual(index, -1, `${text} is on the page`); return index; };

test("a portal CV in For Review shows Open CV Generator, then Upload the generated PDF, above every other action; Regenerate CV is not a main action", () => {
  const html = page(portalReview("for_review"));
  assert.ok(html.includes(CV_STEPS_TEXT));
  const first = at(html, "Open CV Generator"), second = at(html, "Upload the generated PDF"), upload = at(html, "Upload PDF"), other = at(html, "Request changes");
  assert.ok(first < second && second < upload && upload < other, "steps 1 and 2, then the other actions");
  assert.match(html, /<ol class="ds-action-steps" aria-label="CV Generator steps">/);
  assert.ok(html.indexOf("Download photo") > first && html.indexOf("Download photo") < second, "the photo download sits with step 1");
  assert.doesNotMatch(html, /Regenerate CV|Generate FXP CV/, "Regenerate CV is in the closed actions menu, not among the actions");
  assert.match(html, /aria-label="More CV actions"/, "the menu is there");
  assert.doesNotMatch(html, />Approve</, "no approval from For Review");
  assert.doesNotMatch(html, /Open PDF</, "the PDF is in the CV card's PDF row");
});

test("a legacy CV in For Review keeps today's page: Open PDF, Approve, Request changes, and the upload", () => {
  const html = page(review("for_review"));
  assert.doesNotMatch(html, /ds-action-steps|Open CV Generator/);
  const open = at(html, "Open PDF"), approve = at(html, ">Approve<"), request = at(html, "Request changes"), upload = at(html, "Upload the prepared PDF. The player is emailed.");
  assert.ok(open < approve && approve < request && request < upload);
  assert.doesNotMatch(html, /More CV actions/, "a legacy CV has no answers to regenerate from");
});

test("a portal CV in For Revision shows the note first, then the generator and the upload as steps, and says who asked (issue #654); an approved portal CV keeps its hosted link and the menu", () => {
  const html = page(portalReview("revision_requested", { latestNote: "Fix my position.", revisionBy: "player" }));
  const note = at(html, "The player asked for a change"), first = at(html, "Open CV Generator"), second = at(html, "Upload the generated PDF");
  assert.ok(html.indexOf("Fix my position.") > note && note < first && first < second, "the note, then step 1, then step 2");
  assert.match(html, /Make the change in the generator, download the PDF, upload it here/);
  assert.match(html, /The player&#x27;s latest change request:/, "the answers panel names the player's request");
  assert.doesNotMatch(html, /Waiting on the player|>Approve<|Request changes|You asked the player|Your latest request to the player|The player replies in Messages/);
  const own = page(portalReview("revision_requested", { latestNote: "Add your clubs.", revisionBy: "admin" }));
  assert.match(own, /You asked the player for changes/, "the admin's own Request changes is labelled as the admin's");
  assert.match(own, /The player replies in Messages\. Then make the change in the generator/, "and the player answers in Messages before the change");
  assert.match(own, /Your latest request to the player:/, "the answers panel names the admin's request");
  assert.doesNotMatch(own, /The player asked for a change|The player&#x27;s latest change request/);
  const legacy = page(review("revision_requested", { latestNote: "Fix my position.", revisionBy: "player" }));
  assert.match(legacy, /The player asked for a change/); assert.doesNotMatch(legacy, /Open CV Generator|ds-action-steps/, "a legacy CV has no generator");
  const bare = page(portalReview("revision_requested", { latestNote: "Fix my position." }));
  assert.doesNotMatch(bare, /The player asked for a change|You asked the player/, "no server answer, no claim about who asked");
  const approved = page(portalReview("approved", { approvedAt: "2026-12-18T10:00:00.000Z" }));
  assert.match(approved, /Open hosted link/); assert.match(approved, /aria-label="More CV actions"/); assert.doesNotMatch(approved, /Regenerate CV/);
});

test("who asked for a change comes from the table's row for the move into For Revision, not from the actor (issue #654)", () => {
  assert.equal(cvRevisionBy("ready_for_player"), "player");
  assert.equal(cvRevisionBy("for_review"), "admin");
  for (const status of ["not_started", "own_check", "own_failed", "form_sent", "revision_requested", "approved"] as const) assert.equal(cvRevisionBy(status), undefined, `${status} does not move to For Revision`);
  for (const rule of CV_RULES.filter(row => row.to === "revision_requested")) assert.equal(cvRevisionBy(rule.from), rule.actor, `${rule.from} ${rule.action}`);
  assert.equal(cvAwaitsPlayer("revision_requested", "admin"), true, "the admin asked: the player answers");
  assert.equal(cvAwaitsPlayer("revision_requested", "player"), false, "the player asked: the team works");
  assert.equal(cvAwaitsPlayer("revision_requested", undefined), false);
  assert.equal(cvAwaitsPlayer("for_review", "admin"), false, "only in For Revision");
});

const cv = (status: PlayerCv["status"], extra: Partial<PlayerCv> = {}): PlayerCv => ({ status, source: "generated", note: null, hasFile: true, contactId: "c1", reviewUrl: null, ...extra });
const card = (value: PlayerCv | null) => renderPage(h(CvCard, { cv: value, oldLink: "" }));

test("the player's CV card shows the buttons the table gives the player", () => {
  const ready = card(cv("ready_for_player", { portalFlow: true, pdfRef: "0123456789abcdef" }));
  assert.match(ready, />Approve</); assert.match(ready, />Ask for a change</);
  for (const status of ["for_review", "approved", "own_check"] as const) assert.doesNotMatch(card(cv(status, { portalFlow: true })), />Approve<|Ask for a change/, `${status}: no decision buttons`);
  for (const portalFlow of [true, false]) {
    const revision = card(cv("revision_requested", { portalFlow, note: "Fix my position.", revisionBy: "player" }));
    assert.match(revision, /The team is updating your CV/, `issue #654: the team is on it (portal ${portalFlow})`);
    assert.match(revision, /Fix my position\./, "and the note stays on the card");
    assert.doesNotMatch(revision, /Edit your answers|send them to the team again|Loading your CV form|<form/i, "no form and no send-again");
    assert.doesNotMatch(revision, /Reply to the team|\/player\/messages/, "a change the player asked for needs no reply from them");
    // A change the team asked for is the player's to answer: the note, and the way to Messages. Still no form.
    const asked = card(cv("revision_requested", { portalFlow, note: "Add your clubs.", revisionBy: "admin" }));
    assert.match(asked, /The team asked you for a change to your CV/, `the admin asked (portal ${portalFlow})`);
    assert.doesNotMatch(asked, /The team is updating your CV/);
    assert.match(asked, /Add your clubs\./, "the note is on the card");
    assert.match(asked, /<a [^>]*href="\/player\/messages\/team"[^>]*>.*Reply to the team<\/a>/, "with the link to the team conversation");
    assert.doesNotMatch(asked, /Edit your answers|send them to the team again|Loading your CV form|<form/i, "and no form");
  }
  // The form loads its answers in the browser, so the server markup holds its loading line: that is the form mounted.
  assert.match(card(cv("form_sent", { portalFlow: true })), /Loading your CV form/, "the form is open in form_sent");
  assert.match(card(null), /Loading your CV form/, "and with no CV yet");
  assert.doesNotMatch(card(cv("for_review", { portalFlow: true })), /Loading your CV form/, "and closed once it is with the team");
});

test("the generator token gate follows the table: For Review and For Revision (issue #654) of a portal CV with submitted answers only", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const at = "2026-12-18T10:00:00.000Z", answers = JSON.stringify({ ...emptyCvAnswers(), name: "Ann Example" });
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('ann','Ann Example','ann@example.test','player','active',1,0,0)").run();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('adm','Admin','adm@example.test','admin','active',1,0,0)").run();
    const seed = async (contact: string, status: string, portal: 0 | 1, submitted = true) => {
      await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,'generated',?,NULL,NULL,?,?)").bind(contact, "ann", "Ann Example", status, at, at).run();
      await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,updated_at) VALUES (?,?,1,?,1,?,?,?,?)")
        .bind(contact, answers, submitted ? answers : null, submitted ? `sub-${contact}` : null, portal, at, at).run();
    };
    for (const status of CV_STORED_STATUSES) await seed(`p-${status}`, status, 1);
    await seed("l-for_review", "for_review", 0);
    await seed("n-for_review", "for_review", 1, false);
    const refusal = async (contact: string) => issueGeneratorToken(database, contact, "adm").then(() => null, (error: unknown) => (error instanceof CvError ? error.status : "other"));
    for (const status of CV_STORED_STATUSES) assert.equal(await refusal(`p-${status}`), status === "for_review" || status === "revision_requested" ? null : 409, `portal CV in ${status}`);
    assert.equal(await refusal("l-for_review"), 409, "a CV that is not a portal CV has no answers to open");
    assert.equal(await refusal("n-for_review"), 409, "no submitted answers");
    assert.equal(await refusal("missing"), 404);
  } finally { await proxy.dispose(); }
});
