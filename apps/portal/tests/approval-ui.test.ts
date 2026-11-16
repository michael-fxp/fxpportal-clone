import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApprovalHeader, ApproveDialog, DecisionControls, DecisionNote, READ_ONLY_NOTE } from "../src/components/player-approval-detail";
import { PaymentLinkButton } from "../src/components/payment-link-button";
import { approvalColumns, rowMenuItems } from "../src/components/player-approvals-page";
import { OnboardingForm } from "../src/components/onboarding-form";
import { APPROVAL_VIEWS, PAYMENT_CHECK_LABEL, applicationGroups, approvalStatusLabel, canDecide, canView, canViewApprovals, canViewReceipt, playerContact, programPathway, reviewGroups, showsStatusCard } from "../src/lib/player-approvals";
import type { ApprovalRow, ApprovalViewer } from "../src/lib/player-approvals";
import type { PaymentsDetail } from "../src/lib/payments";

/*
 * Plan 0039, the pages as markup (no browser here): the Approve dialog's wording and its disabled button, the queue's columns and cells, and the form's button.
 * Clicking is covered by the Playwright spec, which runs against a deployed portal.
 */
// tsx applies the portal's tsconfig (automatic JSX) only to files it includes, so the design-system sources it compiles from the workspace use the classic runtime and look up a global React.
Object.assign(globalThis, { React });
const html = (node: ReactNode) => renderToStaticMarkup(node as never);
const plain = (node: ReactNode) => html(node).replace(/<span class="fxp-figure">([^<]*)<\/span>/g, "$1");
const payments = (summary: Partial<PaymentsDetail["summary"]>): PaymentsDetail => ({ currency: "USD", summary: { currency: "USD", priceMinor: 120000, verifiedMinor: 0, provisionalMinor: 60000, reportedMinor: 60000, remainingMinor: 120000, unreportedMinor: 60000, ...summary } } as PaymentsDetail);
/** The dialog with the figure markers taken out, so its wording can be read as text. */
const dialog = (patch: Partial<Parameters<typeof ApproveDialog>[0]> = {}) => plain(createElement(ApproveDialog, { name: "Ada Lovelace", parentEmailMissing: false, payments: payments({}), busy: false, error: "", onApprove: () => undefined, onClose: () => undefined, ...patch }));

test("the Approve dialog says approval confirms the sale and payment information were reviewed, shows reported against verified, and needs the tick before Approve is enabled", () => {
  const markup = dialog();
  assert.match(markup, /Approving confirms that you reviewed the sale and the payment information/);
  assert.match(markup, /Emails the player[\s\S]*Updates GHL[\s\S]*tags it pro_pathway/, "the two things approval does");
  assert.doesNotMatch(markup, /Confirms the sale and payment information were reviewed|Nothing else changes/, "the simplified dialog drops the repeated cards");
  assert.match(markup, /Reported USD 600, verified USD 0/);
  assert.ok(markup.includes(PAYMENT_CHECK_LABEL) && PAYMENT_CHECK_LABEL === "I verified the actual payment (not only the receipt)");
  assert.match(markup, /<input[^>]*type="checkbox"/);
  assert.doesNotMatch(markup.match(/<input[^>]*type="checkbox"[^>]*>/)![0], /checked/, "the tick starts empty");
  assert.match(markup, /<button class="btn btn-primary" disabled="" type="button">Approve<\/button>/, "Approve is off until the tick");
  assert.match(markup, /<button class="btn btn-secondary" type="button">Cancel<\/button>/, "Cancel is always available");
  assert.doesNotMatch(markup, /Not confirmed|does not confirm payment/, "the old sentence is gone");
});

test("the Approve dialog shows its amounts as figures, in the same words", () => {
  const markup = html(createElement(ApproveDialog, { name: "Ada Lovelace", parentEmailMissing: false, payments: payments({ verifiedMinor: 20000, provisionalMinor: 40000 }), busy: false, error: "", onApprove: () => undefined, onClose: () => undefined }));
  assert.match(markup, /Reported <span class="fxp-figure">USD 600<\/span>, verified <span class="fxp-figure">USD 200<\/span>/);
  assert.match(markup, /<span class="fxp-figure">USD 400<\/span> reported is not verified yet/);
});

test("with no verified payment the dialog says so and still offers the tick; with part or all verified it says what is left", () => {
  assert.match(dialog(), /No reported payment is verified yet[\s\S]*tick the box below to approve without a verified payment/);
  const partial = dialog({ payments: payments({ verifiedMinor: 20000, provisionalMinor: 40000 }) });
  assert.match(partial, /Reported USD 600, verified USD 200/);
  assert.match(partial, /USD 400 reported is not verified yet/);
  assert.doesNotMatch(partial, /No reported payment is verified yet/);
  const all = dialog({ payments: payments({ verifiedMinor: 60000, provisionalMinor: 0 }) });
  assert.match(all, /Reported USD 600, verified USD 600/);
  assert.doesNotMatch(all, /is not verified yet|No reported payment/);
  const none = dialog({ payments: null });
  assert.match(none, /Payment figures are not available/);
  assert.match(none, /disabled=""[^>]*>Approve/, "even then Approve waits for the tick");
  assert.match(dialog({ parentEmailMissing: true }), /Parent email not sent/);
  assert.match(dialog({ error: "Could not record." }), /Could not record\./);
});

const row: ApprovalRow = {
  id: "s1", playerName: "Ada Lovelace", playerEmail: "ada@example.com", program: "Single Window", submittedAt: "2026-10-22T10:00:00.000Z", status: "pending_review", repeatCount: 1,
  currency: "USD", totalPrice: "1200.00", amountReported: "600.00", paymentPlan: "split", receipt: { type: "image/png", size: 1024 },
};

test("the queue has the plan's columns; money is shown like the rest of the portal, the agreement as Full, Split or Custom, and the last column is one Action menu", () => {
  const opened: string[] = [], columns = approvalColumns(item => opened.push(`details ${item.id}`), item => opened.push(`proof ${item.id}`));
  assert.deepEqual(columns.map(column => column.header), ["Player name", "Program", "Program price", "Amount reported", "Payment agreement", "Submission date", "Status", "Action"]);
  const cell = (key: string, item = row) => html(columns.find(column => column.key === key)!.render(item) as ReactNode);
  assert.match(cell("name"), /Ada Lovelace[\s\S]*ada@example\.com/);
  assert.equal(cell("price"), "USD 1,200");
  assert.equal(cell("reported"), "USD 600");
  assert.equal(cell("agreement"), "Split");
  assert.match(cell("status"), /Pending Approval/);
  assert.match(cell("status"), /Repeat/);
  assert.deepEqual(columns.map(column => column.key), ["name", "program", "price", "reported", "agreement", "submitted", "status", "actions"]);
  const trigger = cell("actions");
  assert.match(trigger, /<button[^>]*aria-label="Actions for Ada Lovelace"[^>]*>/);
  assert.match(trigger, /<button[^>]*aria-haspopup="menu"[^>]*>/);
  assert.match(trigger, /aria-expanded="false"/);
  assert.doesNotMatch(trigger, /role="menu"|role="menuitem"|View details|View proof of payment/, "the menu is not rendered until it is opened");
  assert.match(cell("actions", { ...row, playerName: "" }), /aria-label="Actions for ada@example\.com"/, "without a name the email labels the menu");
  const empty = { ...row, receipt: null, totalPrice: "", amountReported: "", paymentPlan: "", currency: "" };
  for (const key of ["price", "reported", "agreement"]) assert.match(cell(key, empty), /—/, `${key} shows a dash when not given`);
  assert.equal(cell("agreement", { ...row, paymentPlan: "custom" }), "Custom");
  assert.equal(cell("reported", { ...row, amountReported: "600.50" }), "USD 600.50");
  assert.deepEqual(opened, [], "nothing opens until a menu item is chosen");
});

test("the player name links to the review page; with no name the email is the link and is not repeated below (plan 0079)", () => {
  const columns = approvalColumns(() => undefined, () => undefined), name = (item: ApprovalRow) => html(columns.find(column => column.key === "name")!.render(item) as ReactNode);
  assert.match(name(row), /<a class="player-name-link" href="\/approvals\/s1">Ada Lovelace<\/a><br\/><span class="muted approval-email">ada@example\.com<\/span>/);
  const nameless = name({ ...row, playerName: "" });
  assert.match(nameless, /<a class="player-name-link" href="\/approvals\/s1">ada@example\.com<\/a>/);
  assert.equal(nameless.match(/ada@example\.com/g)?.length, 1, "the email is not repeated");
  assert.match(name({ ...row, id: "a/b" }), /href="\/approvals\/a%2Fb"/, "the id cannot change the path");
  assert.equal(rowMenuItems(row, () => undefined, () => undefined).length, 2, "the Action menu is still there");
});

test("the Action menu offers View details and View proof of payment in that order; the proof item is disabled without a receipt", () => {
  const opened: string[] = [], details = (item: ApprovalRow) => opened.push(`details ${item.id}`), proof = (item: ApprovalRow) => opened.push(`proof ${item.id}`);
  const items = rowMenuItems(row, details, proof);
  assert.deepEqual(items.map(item => item.label), ["View details", "View proof of payment"]);
  assert.deepEqual(items.map(item => Boolean(item.disabled)), [false, false], "a row with a receipt has both items enabled");
  items[0].onSelect(); items[1].onSelect();
  assert.deepEqual(opened, ["details s1", "proof s1"]);
  const without = rowMenuItems({ ...row, receipt: null }, details, proof);
  assert.deepEqual(without.map(item => item.label), ["View details", "View proof of payment"], "every menu has the same shape");
  assert.deepEqual(without.map(item => Boolean(item.disabled)), [false, true], "View details stays enabled, the proof is off without a receipt");
});

test("a closer's row adds Edit and resubmit only when the server says the submission was sent back and not replaced; the proof item follows the receipt", () => {
  const opened: string[] = [], on = (label: string) => (item: ApprovalRow) => opened.push(`${label} ${item.id}`);
  const sentBack: ApprovalRow = { ...row, status: "changes_requested", canResubmit: true };
  const items = rowMenuItems(sentBack, on("details"), on("proof"), on("resubmit"));
  assert.deepEqual(items.map(item => item.label), ["View details", "View proof of payment", "Edit and resubmit"]);
  assert.deepEqual(items.map(item => Boolean(item.disabled)), [false, false, false]);
  items[2].onSelect();
  assert.deepEqual(opened, ["resubmit s1"]);
  for (const other of [{ ...sentBack, canResubmit: false }, { ...row, status: "approved" as const, canResubmit: false }, row]) {
    assert.deepEqual(rowMenuItems(other, on("details"), on("proof"), on("resubmit")).map(item => item.label), ["View details", "View proof of payment"], "no Edit and resubmit: replaced, another status, or an admin's row");
  }
  assert.deepEqual(rowMenuItems(sentBack, on("details"), on("proof")).map(item => item.label), ["View details", "View proof of payment"], "without a handler the item is not offered");
  assert.deepEqual(rowMenuItems({ ...sentBack, receipt: null }, on("details"), on("proof"), on("resubmit")).map(item => Boolean(item.disabled)), [false, true, false], "a closer's row without a receipt keeps the item, disabled");
  // The trigger is still one Action menu for a closer, and the link target is built by the page from the row id.
  const columns = approvalColumns(on("details"), on("proof"), on("resubmit"));
  assert.match(html(columns.find(column => column.key === "actions")!.render(sentBack) as ReactNode), /aria-label="Actions for Ada Lovelace"/);
});

test("the review page: a closer sees the read-only note and no decision button; the approver sees the buttons while pending; an admin who is not the approver sees the explanation", () => {
  const controls = (patch: Partial<Parameters<typeof DecisionControls>[0]> = {}) => html(createElement(DecisionControls, { pending: true, canDecide: false, readOnly: false, onDecide: () => undefined, ...patch }));
  const note = (patch: Partial<Parameters<typeof DecisionNote>[0]> = {}) => html(createElement(DecisionNote, { pending: true, canDecide: false, readOnly: false, ...patch }));
  assert.equal(READ_ONLY_NOTE, "Read only. The approver decides; the reason appears here.");
  const link = createElement(PaymentLinkButton, { id: "s1", endpoint: "/api/approvals", playerName: "P", segment: true, onNotice: () => undefined });
  for (const pending of [true, false]) {
    assert.match(note({ readOnly: true, pending }), /Read only\. The approver decides; the reason appears here\./);
    assert.equal(controls({ readOnly: true, pending }), "", `a closer gets no decision control (pending: ${pending})`);
    assert.equal(controls({ readOnly: true, pending, canDecide: true, before: link }), "", "even a mistaken canDecide or link cannot show a button to a read-only view");
  }
  const approver = controls({ canDecide: true });
  assert.match(approver, />Approve<\/button>[\s\S]*>Request changes<\/button>[\s\S]*>Put on hold<\/button>/);
  assert.match(approver, /^<div role="group" aria-label="Actions"[^>]*class="ds-button-group ds-button-group--md ds-button-group--default ds-button-group--stack"/, "the decisions are one ButtonGroup (plan 0105)");
  assert.equal(approver.match(/class="ds-button-group__item"/g)?.length, 3, "three segments");
  assert.doesNotMatch(approver, /Read only|Player Approver/, "the buttons carry no note");
  assert.equal(controls(), "", "an admin who is not the approver gets no group without a link");
  assert.match(note(), /Player Approver only/);
  assert.equal(note({ canDecide: true }), "");
  assert.equal(controls({ pending: false }), "", "nothing to decide once decided");
  assert.equal(note({ pending: false }), "");
  assert.equal(controls({ pending: false, before: link }).match(/<button/g)?.length, 1, "after a decision only the link segment remains");
});

test("the approver's actions are one joined ButtonGroup: the payment link segment first, then Approve, Request changes and Put on hold, no separate button and no portal CSS on the group", () => {
  const link = createElement(PaymentLinkButton, { id: "s1", endpoint: "/api/approvals", playerName: "P", segment: true, onNotice: () => undefined });
  const markup = html(createElement(DecisionControls, { pending: true, canDecide: true, readOnly: false, onDecide: () => undefined, before: link }));
  assert.equal(markup.match(/class="ds-button-group[ "]/g)?.length, 1, "exactly one ds-button-group");
  assert.match(markup, /^<div role="group" aria-label="Actions"[^>]*class="ds-button-group [^"]*"[^>]*>[\s\S]*<\/div>$/, "the group is the whole output");
  const segments = [...markup.matchAll(/<button type="button" class="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)];
  assert.deepEqual(segments.map(match => match[2]!.replace(/<svg[\s\S]*?<\/svg>/g, "")), ["Send payment link", "Approve", "Request changes", "Put on hold"]);
  for (const [, className, label] of segments) {
    assert.equal(className, "ds-button-group__item", `${label} is a segment`);
    assert.match(label!, /^<svg/, "each segment has its icon before the label");
  }
  assert.doesNotMatch(markup, /class="[^"]*\b(btn|ds-button|fxp-action-group|approval-actions)[\s"]/, "no separate Button or action row");
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.doesNotMatch(css, /ds-button-group/, "the portal leaves the group's look to the design system");
  assert.doesNotMatch(css, /\.(approval-status-card|cv-card__actions)[^{},]*(\sbutton|\s\*|>\s*\*)[^{},]*\{/, "no card or row rule reaches into the segments");
});

const viewer = (patch: Partial<ApprovalViewer>): ApprovalViewer => ({ id: "u1", email: "u@example.com", name: "U", role: "admin", status: "active", mustChangePassword: false, hubs: [], isPlayerApprover: false, ...patch });

test("who may open the queue: active admins and closers past the default password; only admins keep the other permissions", () => {
  assert.deepEqual([canViewApprovals(viewer({})), canViewApprovals(viewer({ role: "closer" }))], [true, true]);
  for (const patch of [{ role: "staff" }, { role: "staff", hubs: ["closers"] }, { status: "disabled" }, { mustChangePassword: true }, { role: "closer", mustChangePassword: true }, { role: "closer", status: "disabled" }, { role: "other" }]) {
    assert.equal(canViewApprovals(viewer(patch)), false, JSON.stringify(patch));
  }
  const closer = viewer({ role: "closer", isPlayerApprover: true });
  assert.deepEqual([canView(closer), canDecide(closer), canViewReceipt(closer)], [false, false, true], "a closer is not an admin: no decision, no pending badge; the receipt is theirs through the owner filter");
  assert.deepEqual([canView(viewer({})), canDecide(viewer({})), canDecide(viewer({ isPlayerApprover: true })), canViewReceipt(viewer({}))], [true, false, true, true], "admins are unchanged");
  assert.equal(canViewReceipt(viewer({ role: "staff" })), false);
});

test("the onboarding form (plan 0067) saves the registration: its button says Save registration, and it has no Payment method, no Open payment provider button and no receipt field", () => {
  const markup = html(createElement(OnboardingForm));
  assert.match(markup, /<button [^>]*type="submit"[^>]*>Save registration<\/button>/);
  assert.doesNotMatch(markup, /Submit for Admin Approval|>Submit<\/button>/);
  assert.doesNotMatch(markup, /Payment method|payment-channel|Open payment provider|channel-open/i, "no payment method");
  assert.doesNotMatch(markup, /type="file"|Payment receipt|id="receipt"/i, "no receipt field");
  assert.match(markup, /Payment plan/); assert.match(markup, /Total program price/); assert.match(markup, /Currency/);
  assert.match(markup, /WhatsApp number/); assert.match(markup, /privacy statement/);
});

test("the review page's detail controls for an Awaiting payment registration: no decision button for anyone, the admin is told it waits for the receipt", () => {
  const controls = (patch: Partial<Parameters<typeof DecisionControls>[0]> = {}) => html(createElement(DecisionControls, { pending: false, canDecide: true, readOnly: false, onDecide: () => undefined, ...patch }));
  assert.doesNotMatch(controls(), /<button/, "an approver sees no Approve, Reject or Request changes while awaiting payment");
  assert.doesNotMatch(controls({ readOnly: true }), /<button/);
});

test("the queue has an Awaiting payment tab after Pending, and its badge reads Awaiting payment", () => {
  assert.deepEqual(APPROVAL_VIEWS.map(view => view.label), ["Pending", "Awaiting payment", "Approved", "Changes requested", "On hold"]);
  assert.equal(approvalStatusLabel("awaiting_payment"), "Awaiting payment");
  assert.equal(approvalStatusLabel("pending_review"), "Pending Approval");
  const row: ApprovalRow = { id: "w1", playerName: "Wes Waiting", playerEmail: "wes@example.test", program: "VSL", submittedAt: "2026-10-20T10:00:00.000Z", status: "awaiting_payment", repeatCount: 0, currency: "USD", totalPrice: "1200", amountReported: "", paymentPlan: "full", receipt: null };
  const markup = html(createElement("div", null, ...approvalColumns(() => undefined, () => undefined).map(column => column.render(row) as never)));
  assert.match(markup, /Awaiting payment/); assert.match(markup, /Wes Waiting/);
  assert.deepEqual(rowMenuItems(row, () => undefined, () => undefined).map(item => [item.label, Boolean(item.disabled)]), [["View details", false], ["View proof of payment", true]], "no proof of payment yet");
});

test("the review page's profile reads the email and WhatsApp number from the Player group, and Application lists every other group (plan 0080)", () => {
  const groups = reviewGroups({ firstName: "Ana", lastName: "Player", playerEmail: "ana@example.test", whatsappNational: "2025550143", respondentRole: "guardian", parentName: "Pat", guardianEmail: "pat@example.test", program: "VSL" });
  const contact = playerContact(groups);
  assert.equal(contact.email, "ana@example.test");
  assert.match(contact.whatsapp, /2025550143/);
  assert.deepEqual(playerContact([]), { email: "", whatsapp: "" });
  assert.deepEqual(applicationGroups(groups).map(group => group.title), ["Program and payment", "Payment details", "Guardian details"]);
  assert.equal(groups[0].title, "Player", "the list itself is untouched: the API and the closer's page keep the Player group");
});

test("the review page's status card holds only its alerts: repeats, the parent email and awaiting payment (plan 0080; the actions moved to the header band)", () => {
  const quiet = { status: "approved", repeats: 0, parentEmailMissing: false } as const;
  for (const status of ["approved", "rejected", "changes_requested", "pending_review"] as const) assert.equal(showsStatusCard({ ...quiet, status }), false, status);
  for (const patch of [{ status: "awaiting_payment" }, { repeats: 1 }, { status: "pending_review", parentEmailMissing: true }] as const) assert.equal(showsStatusCard({ ...quiet, ...patch }), true, JSON.stringify(patch));
  assert.equal(showsStatusCard({ ...quiet, parentEmailMissing: true }), false, "the parent email warning is for a pending submission only");
});

test("the action ButtonGroup is in the header band's actions slot, the card holding it is gone, and every notice sits right under the band (human request)", () => {
  const source = readFileSync("src/components/player-approval-detail.tsx", "utf8");
  const page = source.slice(source.indexOf("export function PlayerApprovalDetail"), source.indexOf("export function DecisionControls"));
  assert.match(page, /<ApprovalHeader detail=\{detail\} actions=\{hasActions \? actions : undefined\} actionsNote=\{linkState\} \/>/);
  const card = page.slice(page.indexOf('<Card className="approval-status-card">'), page.indexOf("</Card>}"));
  assert.doesNotMatch(card, /DecisionControls|DecisionNote|PaymentLinkButton|linkNotice|stale|notice &&|Payment link:/, "no button, lock or notice in the card");
  const notices = page.slice(page.indexOf('<div className="approval-detail__notice">'), page.indexOf("</div> : null}"));
  const order = ["<DecisionNote", "{linkNotice &&", "{stale &&", "{notice &&"].map(part => notices.indexOf(part));
  assert.ok(order.every(at => at >= 0), "the lock and every notice are under the band");
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(page.indexOf("<ApprovalHeader") < page.indexOf('className="approval-detail__notice"') && page.indexOf('className="approval-detail__notice"') < page.indexOf("<OnboardingSteps"), "directly below the band");
  assert.equal(source.split("{stale &&").length - 1, 1, "the stale refusal renders once");
  assert.equal(source.split("{notice &&").length - 1, 1, "the decision notice renders once");
  // A decision that succeeds or gets a 409 clears the link notice; a failure shown in the dialog does not. Opening Send payment link clears the decision notices.
  assert.match(source, /response\.status === 409\) \{[^}]*setLinkNotice\(null\)/);
  assert.match(source, /setLinkNotice\(null\); setNotice\(DONE\[decision\]\)/);
  assert.equal(source.split("setLinkNotice(null)").length - 1, 2, "no other path clears the link notice");
  assert.match(source, /onNotice=\{next => \{ setLinkNotice\(next\); setNotice\(""\); setStale\(""\); \}\}/);
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.match(css, /\.approval-detail__notice\{display:grid;justify-items:end\}|\.player-detail__notice,\.approval-detail__notice\{display:grid;justify-items:end\}/, "right-aligned like Player Detail's note");
});

test("the header band shows the actions on the right with the payment link state under them, and nothing when there are no actions", () => {
  const base = { applicantName: "Ana", groups: [], reference: "R1", submittedAt: "2026-10-20T10:00:00.000Z", submittedBy: null, linked: false, status: "pending_review", statusLabel: "Pending Approval" } as const;
  const group = createElement(DecisionControls, { pending: true, canDecide: true, readOnly: false, onDecide: () => undefined });
  const withActions = html(createElement(ApprovalHeader, { detail: base, actions: group, actionsNote: "Payment link: Sent" }));
  assert.match(withActions, /ds-detail-header--actions-end/);
  assert.match(withActions, /class="ds-detail-header__actions"><div role="group" aria-label="Actions"/);
  assert.match(withActions, /class="ds-detail-header__note">Payment link: Sent<\/p>/);
  const none = html(createElement(ApprovalHeader, { detail: base, actionsNote: "Payment link: Sent" }));
  assert.doesNotMatch(none, /ds-detail-header__(actions|side|note)|role="group"/);
});

/* Plan 0088: the header band is back on the review page, and the boxes inside its cards are gone. */
const answers = { firstName: "Ana", lastName: "Player", playerEmail: "ana@example.test", whatsappNational: "2025550143", respondentRole: "player", paymentNotes: "internal note" } as const;
const header = (program: string | undefined, patch: Partial<Parameters<typeof ApprovalHeader>[0]["detail"]> = {}) => html(createElement(ApprovalHeader, { detail: {
  applicantName: "Ana Player", groups: reviewGroups({ ...answers, ...(program ? { program } : {}) } as never), reference: "FXP-0001", submittedAt: "2026-11-10T04:08:00.000Z", submittedBy: { name: "Cleo Closer", email: "cleo@example.test" },
  linked: true, status: "pending_review", statusLabel: "Pending Approval", ...patch,
} }));

test("the review page's header: initials, the name as the only h1, the reference and submitted line, the GHL note, email and WhatsApp, the status badge, and no buttons (plan 0088)", () => {
  const markup = header("Single Window");
  assert.match(markup, /^<header class="ds-detail-header"/);
  assert.match(markup, /role="img" aria-label="Ana Player">AP<\/span>/, "initials avatar");
  assert.match(markup, /<h1 [^>]*class="ds-detail-header__title">Ana Player<\/h1>/);
  assert.equal(markup.match(/<h1/g)?.length, 1);
  assert.match(markup, /<span class="fxp-figure">FXP-0001<\/span>/); assert.match(markup, /Submitted /); assert.match(markup, / by Cleo Closer/); assert.match(markup, /Linked to a GHL contact/);
  assert.match(markup, /Email: <\/span><span class="ds-detail-header__value">ana@example\.test/); assert.match(markup, /WhatsApp: /); assert.match(markup, /2025550143/);
  assert.match(markup, /fxp-status--warning">Pending Approval</);
  assert.doesNotMatch(markup, /<button|ds-detail-header__actions|Send Message|Edit/, "no actions unless the page passes its group");
  assert.doesNotMatch(markup, /internal note|Age \d|Passport|Position|Non-EU|player-flag/, "no position, age or passport, and nothing else from the answers");
  assert.match(header("Single Window", { applicantName: "", submittedBy: null, linked: false }), /class="ds-detail-header__title">ana@example\.test<\/h1>.*via the public form/s);
  assert.doesNotMatch(header("Single Window", { linked: false }), /Linked to a GHL contact/);
});

test("the header's pathway line comes from the submission's program: 1-Window, 2-Window, VSL by its name, and no line without a program (plan 0088, decision 2)", () => {
  const line = (text: string) => new RegExp(`<p class="ds-detail-header__meta"><span class="ds-detail-header__part">${text}</span></p>`);
  assert.match(header("Single Window"), line("1-Window Pathway"));
  assert.match(header("Double Window"), line("2-Window Pathway"));
  assert.match(header("VSL"), line("VSL"));
  assert.doesNotMatch(header("VSL"), /Pathway/);
  const none = header(undefined);
  assert.doesNotMatch(none, /Pathway|VSL/);
  assert.equal(none.split('class="ds-detail-header__meta"').length - 1, 2, "no empty line: the reference line and the contact line only");
  assert.equal(programPathway([]), "");
  assert.equal(programPathway(reviewGroups({ program: "Double Window" } as never)), "2-Window Pathway");
});

test("the review page uses the header in place of the screen-reader-only h1, first in the grid, and the flat Application and Activity history; its outer cards and headings stay (plan 0088)", () => {
  const source = readFileSync("src/components/player-approval-detail.tsx", "utf8");
  const page = source.slice(source.indexOf("export function PlayerApprovalDetail"), source.indexOf("export function DecisionControls"));
  assert.match(page, /<div className="admin-grid">\s*<ApprovalHeader detail=\{detail\}/);
  assert.doesNotMatch(page, /<h1/, "the header's title is the page's one h1");
  assert.ok(page.indexOf("<ApprovalHeader") < page.indexOf("<OnboardingSteps"), "above the steps card");
  assert.match(page, /<h2 className="section-title">Application<\/h2>\s*<ReviewSections variant="flat"/);
  assert.match(page, /<DecisionHistory variant="flat" items=\{activity\}/);
  for (const heading of ["Application", "Activity history"]) assert.match(page, new RegExp(`<Card>\\s*<h2 className="section-title">${heading}</h2>`), heading);
  assert.match(page, /<ReviewSections variant="flat"[\s\S]*?<h3>Payment receipt<\/h3>[\s\S]*?<\/ReviewSections>/, "the receipt is a flat section inside the Application card");
  assert.match(page, /<PaymentsCard id=\{detail\.id\} variant="review"/);
});
