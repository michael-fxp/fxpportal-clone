import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { APPROVER_ONLY_NOTE, ApprovalSummary, ApproveDialog, DecisionControls, READ_ONLY_NOTE, decisionNote, summaryDetails, summaryMenu } from "../src/components/player-approval-detail";
import { approvalColumns, rowMenuItems } from "../src/components/player-approvals-page";
import { OnboardingForm } from "../src/components/onboarding-form";
import { APPROVAL_VIEWS, PAYMENT_CHECK_LABEL, applicationFields, applicationGroups, approvalStatusLabel, canDecide, canView, canViewApprovals, canViewReceipt, playerContact, programPathway, reviewGroups } from "../src/lib/player-approvals";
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

test("the Approve dialog says approval confirms the sale and payment information were reviewed, shows the reported amount, and needs the tick before Approve is enabled", () => {
  const markup = dialog();
  assert.match(markup, /Approving confirms that you reviewed the sale and the payment information/);
  assert.match(markup, /Emails the player[\s\S]*Updates GHL[\s\S]*tags it pro_pathway/, "the two things approval does");
  assert.doesNotMatch(markup, /Confirms the sale and payment information were reviewed|Nothing else changes/, "the simplified dialog drops the repeated cards");
  assert.match(markup, /Amount[\s\S]*\$600\.00/);
  assert.ok(markup.includes(PAYMENT_CHECK_LABEL) && PAYMENT_CHECK_LABEL === "I verified the actual payment (not only the receipt)");
  assert.match(markup, /<input[^>]*type="checkbox"/);
  assert.doesNotMatch(markup.match(/<input[^>]*type="checkbox"[^>]*>/)![0], /checked/, "the tick starts empty");
  assert.match(markup, /<button class="btn btn-primary" disabled="" type="button">Approve<\/button>/, "Approve is off until the tick");
  assert.match(markup, /<button class="btn btn-secondary" type="button">Cancel<\/button>/, "Cancel is always available");
  assert.doesNotMatch(markup, /Not confirmed|does not confirm payment/, "the old sentence is gone");
});

test("the Approve dialog shows its amounts as figures, in the same words", () => {
  const markup = html(createElement(ApproveDialog, { name: "Ada Lovelace", parentEmailMissing: false, payments: payments({ verifiedMinor: 20000, provisionalMinor: 40000 }), busy: false, error: "", onApprove: () => undefined, onClose: () => undefined }));
  assert.match(markup, /Amount[\s\S]*<span class="fxp-figure">\$600\.00<\/span>/);
  assert.match(markup, /<span class="fxp-figure">\$400\.00<\/span> reported is not verified yet/);
});

test("with no verified payment the dialog says so and still offers the tick; with part or all verified it says what is left", () => {
  assert.match(dialog(), /No reported payment is verified yet[\s\S]*tick the box below to approve without a verified payment/);
  const partial = dialog({ payments: payments({ verifiedMinor: 20000, provisionalMinor: 40000 }) });
  assert.match(partial, /Amount<\/p><p class="fxp-item__description">\$600\.00</);
  assert.match(partial, /\$400\.00 reported is not verified yet/);
  assert.doesNotMatch(partial, /No reported payment is verified yet/);
  const all = dialog({ payments: payments({ verifiedMinor: 60000, provisionalMinor: 0 }) });
  assert.match(all, /Amount<\/p><p class="fxp-item__description">\$600\.00</);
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
  assert.equal(cell("price"), "$1,200.00");
  assert.equal(cell("reported"), "$600.00");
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
  assert.equal(cell("reported", { ...row, amountReported: "600.50" }), "$600.50");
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
  assert.match(markup, /WhatsApp number/); assert.doesNotMatch(markup, /privacy statement/i, "the player agrees on the set-password screen (issue #791)");
});

test("the queue has an Awaiting payment tab after Pending, and its badge reads Awaiting payment", () => {
  assert.deepEqual(APPROVAL_VIEWS.map(view => view.label), ["Pending", "Awaiting payment", "Payments to check", "Approved", "Changes requested", "On hold"]);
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

/* Issue #543: Approval Details in one column, the summary card leading. */
const answers = { firstName: "Ana", lastName: "Player", playerEmail: "ana@example.test", whatsappNational: "2025550143", respondentRole: "player", paymentNotes: "internal note" } as const;
const summaryDetail = (program: string | undefined, patch: Partial<Parameters<typeof ApprovalSummary>[0]["detail"]> = {}) => ({
  id: "s1", applicantName: "Ana Player", groups: reviewGroups({ ...answers, ...(program ? { program } : {}) } as never), reference: "FXP-0A1B2C3D", submittedAt: "2026-11-10T04:08:00.000Z",
  submittedBy: { name: "Cleo Closer", email: "cleo@example.test" }, linked: true, status: "pending_review" as const, statusLabel: "Pending Approval", ...patch,
});
const summary = (props: Partial<Parameters<typeof ApprovalSummary>[0]> = {}, program: string | undefined = "Single Window") => html(createElement(ApprovalSummary, { detail: summaryDetail(program), ...props }));
const source = () => readFileSync("src/components/player-approval-detail.tsx", "utf8");
const pageOf = (text: string) => text.slice(text.indexOf("export function PlayerApprovalDetail"), text.indexOf("export function ApproveDialog"));

test("the summary card: initials, the name as the only h1, the status badge, then the details row with the Registration ID, pathway, submitted line, mailto and tel links (decision 1, AC 1)", () => {
  const markup = summary();
  assert.match(markup, /^<section class="form-card ds-record-summary" aria-labelledby=/);
  assert.match(markup, /class="ds-avatar ds-avatar--lg ds-record-summary__avatar" data-tone="1" aria-hidden="true">AP<\/span>/);
  assert.match(markup, /<h1 [^>]*class="ds-record-summary__title">Ana Player<\/h1>/);
  assert.equal(markup.match(/<h1/g)?.length, 1);
  assert.match(markup, /fxp-status--warning">Pending Approval</);
  const fields = [...markup.matchAll(/<dt>([^<]+)<\/dt>/g)].map(match => match[1]);
  assert.deepEqual(fields, ["Registration ID", "Pathway", "Submitted", "Email", "WhatsApp"]);
  assert.match(markup, /<dd class="fxp-figure"><svg[\s\S]*?<\/svg>FXP-0A1B2C3D<\/dd>/);
  assert.match(markup, /<dt>Pathway<\/dt><dd><svg[\s\S]*?<\/svg>1-Window Pathway<\/dd>/);
  assert.match(markup, /<dt>Submitted<\/dt><dd><svg[\s\S]*?<\/svg><span><span class="fxp-figure">[^<]+<\/span> by Cleo Closer<br\/><span class="muted">Linked to a GHL contact<\/span><\/span><\/dd>/);
  assert.match(markup, /<a href="mailto:ana@example\.test">ana@example\.test<\/a>/);
  assert.match(markup, /<a href="tel:\+?\d+"><span class="fxp-figure">[^<]*2025550143<\/span><\/a>/);
  assert.doesNotMatch(markup, /internal note|Age \d|Passport|Position/, "nothing else from the answers");
  assert.doesNotMatch(markup, /ds-record-summary__actions|ds-record-summary__note/, "no actions and no note unless given");
  const nameless = html(createElement(ApprovalSummary, { detail: summaryDetail("VSL", { applicantName: "", submittedBy: null, linked: false }) }));
  assert.match(nameless, /class="ds-record-summary__title">ana@example\.test<\/h1>/);
  assert.match(nameless, /via the public form/); assert.doesNotMatch(nameless, /Linked to a GHL contact/);
  assert.match(nameless, /<dt>Pathway<\/dt><dd><svg[\s\S]*?<\/svg>VSL<\/dd>/);
});

test("the pathway detail comes from the submission's program; without one it shows a dash (plan 0088, decision 2)", () => {
  const pathway = (program: string | undefined) => summaryDetails(summaryDetail(program)).find(field => field.label === "Pathway")!.value;
  assert.equal(pathway("Single Window"), "1-Window Pathway");
  assert.equal(pathway("Double Window"), "2-Window Pathway");
  assert.equal(pathway("VSL"), "VSL");
  assert.equal(pathway(undefined), "");
  assert.match(html(createElement(ApprovalSummary, { detail: summaryDetail(undefined) })), /<dt>Pathway<\/dt><dd><svg[\s\S]*?<\/svg><span class="ds-fact-grid__empty">—<\/span><\/dd>/);
  assert.equal(programPathway([]), "");
});

test("the decisions: only the approver on a pending submission gets Request changes and Approve; a closer, another admin or a decided submission gets none (decision 1, AC 2)", () => {
  const controls = (patch: Partial<Parameters<typeof DecisionControls>[0]> = {}) => html(createElement(DecisionControls, { pending: true, canDecide: true, readOnly: false, onDecide: () => undefined, ...patch }));
  const approver = controls();
  assert.deepEqual([...approver.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(match => match[1]!.replace(/<svg[\s\S]*?<\/svg>/g, "")), ["Request changes", "Approve"]);
  assert.match(approver, /<button[^>]*class="btn btn-secondary"[^>]*>[\s\S]*Request changes<\/button><button[^>]*class="btn btn-primary"[^>]*>[\s\S]*Approve<\/button>/, "Approve is the primary action");
  for (const patch of [{ readOnly: true }, { canDecide: false }, { pending: false }, { readOnly: true, canDecide: true }]) assert.equal(controls(patch), "", JSON.stringify(patch));
});

test("the note under the summary: Read only for a closer, Player Approver only with the approvers' names for another admin, Decided on a date, nothing for the approver (decision 1)", () => {
  assert.equal(READ_ONLY_NOTE, "Read only. The approver decides; the reason appears here.");
  const note = (patch: Partial<Parameters<typeof decisionNote>[0]> = {}) => decisionNote({ status: "pending_review", readOnly: false, canDecide: false, decidedAt: null, approvers: [{ name: "Paula Approver", ready: true }, { name: "New One", ready: false }], ...patch });
  assert.equal(note({ readOnly: true }), READ_ONLY_NOTE);
  assert.equal(note({ readOnly: true, status: "approved", decidedAt: "2026-12-01T10:00:00.000Z" }), READ_ONLY_NOTE, "a closer always reads the same note");
  assert.equal(note(), `${APPROVER_ONLY_NOTE} Approver: Paula Approver.`);
  assert.equal(note({ approvers: [] }), APPROVER_ONLY_NOTE);
  assert.equal(note({ canDecide: true }), "");
  assert.match(note({ status: "approved", decidedAt: "2026-12-01T10:00:00.000Z" }), /^Decided on December 1, 2026\.$/);
  assert.equal(note({ status: "awaiting_payment" }), "", "nothing decided yet while awaiting payment");
  assert.match(summary({ note: READ_ONLY_NOTE }), /<p class="ds-record-summary__note">Read only\. The approver decides; the reason appears here\.<\/p>/);
});

test("the ⋯ menu: Put on hold and Send payment link only for the approver deciding, then Open player detail and Copy registration ID for everyone (decision 6)", () => {
  const calls: string[] = [], on = (name: string) => () => calls.push(name);
  const menu = (decide: boolean, link: { label: string } | null) => summaryMenu({ decide, link, onHold: on("hold"), onLink: on("link"), onOpen: on("open"), onCopy: on("copy") });
  const labels = (entries: ReturnType<typeof summaryMenu>) => entries.map(entry => "divider" in entry ? "---" : entry.label);
  assert.deepEqual(labels(menu(true, { label: "Send payment link" })), ["Put on hold", "Send payment link", "---", "Open player detail", "Copy registration ID"]);
  assert.deepEqual(labels(menu(true, null)), ["Put on hold", "---", "Open player detail", "Copy registration ID"]);
  assert.deepEqual(labels(menu(false, { label: "Send payment link" })), ["Open player detail", "Copy registration ID"], "without the decisions the link is a button of its own");
  const items = menu(true, { label: "Resend payment link" });
  for (const entry of items) if (!("divider" in entry)) entry.onSelect();
  assert.deepEqual(calls, ["hold", "link", "open", "copy"]);
  assert.equal((items[0] as { tone?: string }).tone, "danger", "Put on hold reads as the risky one");
});

test("the page: one column in the PRD's order (summary, Application, Payments, Activity history), no side-by-side columns, and the old stepper row and status card are gone (decision 9)", () => {
  const page = pageOf(source());
  const order = ["<ApprovalSummary", '<Card className="approval-application">', "<PaymentsCard", '<Card className="approval-activity">'].map(part => page.indexOf(part));
  assert.ok(order.every(at => at > 0), "every card is there");
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.doesNotMatch(page, /DetailColumns|OnboardingSteps|approval-progress|approval-status-card|ButtonGroup|PlayerApproverStatus|<h1|ContactLog|Contact log/);
  assert.match(page, /<CardHeader title="Application" badge=\{<StatusBadge tone="neutral" icon="user">Player submission<\/StatusBadge>\} \/>\s*<FactGrid columns=\{3\}/);
  assert.match(page, /"No receipt uploaded\."/, "the receipt's empty state (AC 6)");
  assert.match(page, /<PaymentsCard id=\{detail\.id\} variant="review" onLoaded=\{setPayments\}\s*footer=\{latest && hasLink \? <p className="muted payments-card__link">Payment link: /, "the payment-link line moves to the Payments card (decision 3)");
  assert.match(page, /<CardHeader title="Activity history" count=\{payments \? activity\.length : "…"\} \/>/, "the count waits for the payments (decision 8)");
  assert.match(page, /<DecisionHistory variant="flat" items=\{activity\}/);
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.doesNotMatch(css, /approval-progress|approval-status-card/, "the two-column row's rules are gone");
});

test("the pathway chip is the design-system ProgressStepsPopover fed by journeyProgress, left out for a closer; the notices are in the summary and the results sit under its actions", () => {
  const text = source(), page = pageOf(text);
  assert.match(page, /progress=\{detail\.readOnly \? undefined : <PathwayChip progress=\{journeyProgress\(\{ status: detail\.status, link: latest\?\.state \?\? null, cv: detail\.cvStatus, \.\.\.\(detail\.cvRevisionBy \? \{ cvRevisionBy: detail\.cvRevisionBy \} : \{\}\), video: detail\.videoStatus \}\)\} \/>\}/);
  assert.match(readFileSync("src/components/pathway-chip.tsx", "utf8"), /<ProgressStepsPopover steps=\{progress\.steps\} current=\{progress\.current\} states=\{progress\.states\} label="Onboarding progress" heading="Pathway" \/>/);
  const notices = page.slice(page.indexOf("actionsNotice="), page.indexOf("note={decisionNote"));
  const order = ["{linkNotice &&", "{stale &&", "{notice &&"].map(part => notices.indexOf(part));
  assert.ok(order.every(at => at >= 0), "every action result is under the actions (repo rule: notices under the button)");
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const card = page.slice(page.indexOf("note={decisionNote"), page.indexOf("</ApprovalSummary>"));
  for (const title of ["Repeat submissions", "No Parent Email field in GHL", "Waiting for payment receipt"]) assert.ok(card.includes(title), `${title} is a notice in the summary card (decision 3)`);
  assert.equal(text.split("{stale &&").length - 1, 1, "the stale refusal renders only there");
  assert.equal(text.split("{notice &&").length - 1, 1, "the decision notice renders only there");
  // A decision that succeeds or gets a 409 clears the link notice; a failure shown in the dialog does not. Opening Send payment link clears the decision notices.
  assert.match(text, /response\.status === 409\) \{[^}]*setLinkNotice\(null\)/);
  assert.match(text, /setLinkNotice\(null\); setNotice\(DONE\[decision\]\)/);
  assert.equal(text.split("setLinkNotice(null)").length - 1, 2, "no other path clears the link notice");
  assert.match(text, /onNotice: next => \{ setLinkNotice\(next\); setNotice\(""\); setStale\(""\); \}/);
  // The decision request is unchanged: the version, and paymentCheck only with Approve.
  assert.match(text, /JSON\.stringify\(\{ decision, reason, version: detail\.version, \.\.\.\(decision === "approve" \? \{ paymentCheck: true \} : \{\}\) \}\)/);
  assert.match(page, /sticky=\{decides \|\| canSend\}/, "the phone action bar only when there is an action to take (decision 7)");
});

test("the Application grid: Program, Payment plan, Program price with its currency, Amount paid, Paid on and Notes, then who filled in the form; no Currency row (AC 6)", () => {
  const groups = reviewGroups({ ...answers, program: "Single Window", paymentPlan: "split", currency: "EUR", totalPrice: "2500", amountPaid: "1250", paymentDate: "2026-11-09", respondentRole: "guardian", parentName: "Pat", guardianEmail: "pat@example.test" } as never);
  const fields = applicationFields(groups);
  assert.deepEqual(fields.map(field => field.label), ["Program", "Payment plan", "Program price", "Amount paid", "Paid on", "Notes", "Form completed by", "Parent name", "Parent email"]);
  assert.match(fields[2]!.value, /€2,500\.00/);
  assert.deepEqual(fields.filter(field => field.figure).map(field => field.label), ["Program price", "Amount paid", "Paid on"]);
  const edited = applicationFields(reviewGroups({ ...answers, currency: "EUR", totalPrice: "2500" } as never, { priceMinor: 300000, currency: "EUR" })).map(field => field.label);
  assert.ok(edited.indexOf("Program price (as entered)") < edited.indexOf("Program price (current)"), "an edited price shows both, in order");
});
