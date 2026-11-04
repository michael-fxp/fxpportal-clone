/**
 * Writes every portal email as an HTML file for a look in the browser (plan 0069). Sends nothing, reads no env file and no database: sample data and http://localhost:3000 links only.
 *
 *   pnpm --filter @fxp/portal mail:preview      writes nine files to /tmp/fxp-mail-preview/ and prints their paths
 *
 * Open them with file:// while `pnpm dev` runs, so the logo (http://localhost:3000/email/futxperform-logo.png) loads.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { approvalMail } from "../src/lib/approval-notice";
import { withDefaults } from "../src/lib/onboarding";
import { paymentLinkMail } from "../src/lib/payment-link";
import { playerInviteMail } from "../src/lib/player-invite-mail";
import { staffAuthMail } from "../src/lib/staff-auth-mail";

const BASE = "http://localhost:3000", OUT = "/tmp/fxp-mail-preview";
const token = "0123456789abcdef".repeat(4);
const pay = `${BASE}/pay/${token}`, invite = `${BASE}/accept-invite?token=${token}`, pdf = `${BASE}/api/welcome-pdf/sample.pdf`;
const answers = withDefaults({ firstName: "Ana", lastName: "Player", program: "VSL", currency: "USD", totalPrice: "1200", amountPaid: "600.50" });
const notice = { submissionId: "11111111-2222-3333-4444-555555555555", answers, closer: "Ann Closer", resubmitted: false, baseUrl: BASE };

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
];

await mkdir(OUT, { recursive: true });
for (const [name, html] of files) {
  const path = join(OUT, name);
  await writeFile(path, html);
  console.log(path);
}
console.log(`${files.length} files written; no email was sent.`);
