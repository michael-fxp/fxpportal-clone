/**
 * Writes every portal email as an HTML file for a look in the browser (plan 0069). Sends nothing, reads no env file and no database: sample data and http://localhost:3000 links only.
 *
 *   pnpm --filter @fxp/portal mail:preview      writes the files to /tmp/fxp-mail-preview/ and prints their paths
 *
 * Open them with file:// while `pnpm dev` runs, so the logo (http://localhost:3000/email/futxperform-logo.png) loads.
 *
 * Issue #177: it also writes the player emails on the brand template, and the shared template for the GHL messages (REYNOLD) to docs/email/fxp-email-template.html: GHL merge
 * fields such as {{contact.first_name}} and absolute image addresses on the production portal. That file is committed; docs/email/README.md explains it.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { approvalMail } from "../src/lib/approval-notice";
import { withDefaults } from "../src/lib/onboarding";
import { paymentLinkMail } from "../src/lib/payment-link";
import { playerInviteMail } from "../src/lib/player-invite-mail";
import { staffAuthMail } from "../src/lib/staff-auth-mail";
import { brandButton, brandEmailLayout, brandParagraph, emailSummaryCard } from "../src/lib/email-layout";
import { cardDeclinedMail, cardLinkMail, cardReturnedMail, invoiceMail, letterMail, payerReminderMail, proofRejectedMail, welcomePackMail, youreInMail } from "../src/lib/payment-flow-mail";

const BASE = "http://localhost:3000", OUT = "/tmp/fxp-mail-preview";
const token = "0123456789abcdef".repeat(4);
const pay = `${BASE}/pay/${token}`, invite = `${BASE}/accept-invite?token=${token}`, pdf = `${BASE}/api/welcome-pdf/sample.pdf`;
const answers = withDefaults({ firstName: "Ana", lastName: "Player", program: "VSL", currency: "USD", totalPrice: "1200", amountPaid: "600.50" });
const notice = { submissionId: "11111111-2222-3333-4444-555555555555", answers, closer: "Ann Closer", resubmitted: false, baseUrl: BASE };
// Issue #177: made-up sample values; the WhatsApp number is a reserved fiction number.
const whatsappUrl = "https://wa.me/447700900123";
const letter = {
  playerName: "Ana Player", firstName: "Ana", package: "two_window", windows: "Summer 2027 and Winter 2028", offerExpiresOn: "2026-11-30", deadlineOn: "2026-11-30", reference: "FXP-7K2Q9M",
  paymentOption: "full", btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000, splitFirstMinor: null, splitSecondMinor: null, splitDueDate: null, firstFundsOn: null, baseUrl: BASE, whatsappUrl,
};

const files: [string, string][] = [
  ["payment-link.html", paymentLinkMail({ to: "ana@example.test", firstName: "Ana", link: pay }).html],
  ["player-invite.html", playerInviteMail({ to: "ana@example.test", firstName: "Ana", link: invite }).html],
  ["player-invite-pdf.html", playerInviteMail({ to: "ana@example.test", firstName: "Ana", link: invite, welcomePdfUrl: pdf, contact: "help@futxperform.example / +1 555 0100" }).html],
  ["player-invite-hostile.html", playerInviteMail({ to: "ana@example.test", firstName: "<b>Ana</b>", link: invite, contact: `help@futxperform.example <script>alert("x")</script>` }).html],
  ["approval-new.html", approvalMail(notice).html],
  ["approval-corrected.html", approvalMail({ ...notice, resubmitted: true }).html],
  ["approval-hostile.html", approvalMail({ ...notice, answers: withDefaults({ firstName: "<img src=x onerror=alert(1)>", lastName: `O'Neil & "Sons"`, program: "VSL", currency: "", totalPrice: "", amountPaid: "" }), closer: `<script>alert("x")</script> Ann` }).html],
  ["staff-invite.html", staffAuthMail({ kind: "invite", link: `${BASE}/accept-invite?token=${token}` }).html],
  ["staff-reset.html", staffAuthMail({ kind: "reset", link: `${BASE}/reset-password?token=${token}` }).html],
  ["player-invite-new-flow.html", playerInviteMail({ to: "ana@example.test", firstName: "Ana", link: invite, newFlow: true, intro: "Welcome to FUTXPERFORM. Set your password to open your Player Portal, accept the Terms of Service and complete your payment.", whatsappUrl }).html],
  ["acceptance-letter.html", letterMail({ ...letter, to: "ana@example.test", copy: false, setPasswordUrl: invite }).html],
  ["acceptance-letter-active.html", letterMail({ ...letter, to: "ana@example.test", copy: false }).html],
  ["acceptance-letter-split.html", letterMail({ ...letter, paymentOption: "split", splitFirstMinor: 125000, splitSecondMinor: 125000, to: "ana@example.test", copy: false, setPasswordUrl: invite }).html],
  ["acceptance-letter-parent.html", letterMail({ ...letter, to: "pat@example.test", copy: false, parent: true, setPasswordUrl: invite }).html],
  ["acceptance-letter-copy.html", letterMail({ ...letter, to: "payer@example.test", copy: true }).html],
  ["youre-in.html", youreInMail({ to: "ana@example.test", playerName: "Ana Player", copy: false, baseUrl: BASE, packAttached: true, whatsappUrl }).html],
  ["youre-in-parent.html", youreInMail({ to: "pat@example.test", playerName: "Ana Player", copy: false, parent: true, packAttached: true, baseUrl: BASE, whatsappUrl }).html],
  ["welcome-pack.html", welcomePackMail({ to: "ana@example.test", playerName: "Ana Player", parent: false, baseUrl: BASE, whatsappUrl }).html],
  ["welcome-pack-parent.html", welcomePackMail({ to: "pat@example.test", playerName: "Ana Player", parent: true, baseUrl: BASE, whatsappUrl }).html],
  ["youre-in-copy.html", youreInMail({ to: "payer@example.test", playerName: "Ana Player", copy: true, baseUrl: BASE, whatsappUrl }).html],
  ["proof-rejected.html", proofRejectedMail({ to: "ana@example.test", playerName: "Ana Player", reason: "The amount on the proof does not match.", baseUrl: BASE, whatsappUrl }).html],
  ["card-link.html", cardLinkMail({ to: "ana@example.test", playerName: "Ana Player", standardPrice: "€2,630.00", invoiceUrl: "https://shop.example/invoice", baseUrl: BASE, whatsappUrl }).html],
  ["card-declined.html", cardDeclinedMail({ to: "ana@example.test", playerName: "Ana Player", reason: "Use a Wise transfer.", baseUrl: BASE, whatsappUrl }).html],
  ["card-returned.html", cardReturnedMail({ to: "ana@example.test", playerName: "Ana Player", baseUrl: BASE, whatsappUrl }).html],
  ["payer-reminder.html", payerReminderMail({ to: "payer@example.test", kind: "3d", playerName: "Ana Player", payer: true, amount: "€2,500.00", date: "2026-11-30", baseUrl: BASE, whatsappUrl }).html],
  ["invoice.html", invoiceMail({ to: "ana@example.test", name: "Ana Player", invoiceNumber: "INV-000123", amount: "€2,500.00", baseUrl: BASE, attachment: { filename: "invoice.pdf", content: "" }, whatsappUrl }).html],
];

/** The shared template for GHL (issue #177): production image address, GHL merge fields, one example of each block. Replace the example text and fields per message. */
const PRODUCTION = "https://portal-production.futxperform1.workers.dev";
const ghlTemplate = brandEmailLayout({
  preheader: "{{contact.first_name}}, your FUTXPERFORM place is waiting.", logoUrl: `${PRODUCTION}/email/futxperform-logo.png`,
  headline: "{{contact.first_name}}, your place is waiting.", line: "One line that says why this message matters.", whatsappUrl: "https://wa.me/{{custom_values.support_whatsapp}}",
  blocks: [
    brandParagraph("A short paragraph with the one thing the player should do next."),
    emailSummaryCard([["Program", "{{contact.program}}"], ["Offer deadline", "{{contact.offer_deadline}}"]], "Your offer"),
    brandButton(`${PRODUCTION}/login`, "Open your portal"),
  ],
});
const docs = new URL("../../../docs/email/", import.meta.url);
await mkdir(docs, { recursive: true });
await writeFile(new URL("fxp-email-template.html", docs), `${ghlTemplate}\n`);
console.log(new URL("fxp-email-template.html", docs).pathname);

await mkdir(OUT, { recursive: true });
for (const [name, html] of files) {
  const path = join(OUT, name);
  await writeFile(path, html);
  console.log(path);
}
console.log(`${files.length} files written; no email was sent.`);
