// The Acceptance Letter PDF and its email, made from a local registration's saved letter snapshot with the app's own builders. A local run sends no mail to @example.test, and the PDF is stored
// only when its email goes out. The bank account is made up. It reads no database and sends nothing.
//   pnpm --filter @fxp/portal exec tsx <repo>/.agent/skills/verify/scripts/render-letter.mts <plan.json> <out folder>
// plan.json: the registration's `payment_plans` row, with `second_due_rule` and `second_due_pick_required`. It writes letter.pdf, letter-email.html and letter-email.txt.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderLetterPdf } from "../../../../apps/welcome-pdf/src/render-letter";
import { offerDeadlineDay, valuesFor } from "../../../../apps/portal/src/lib/letter-fields";
import type { LetterSnapshot } from "../../../../apps/portal/src/lib/letter-fields";
import { letterMail } from "../../../../apps/portal/src/lib/payment-flow-mail";
import { dueRule } from "../../../../apps/portal/src/lib/payment-plan";

const [planFile, out] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(planFile, "utf8")), snapshot = JSON.parse(plan.letter_snapshot_json) as LetterSnapshot;
const bank = { accountName: "Verify Account", bankName: "Verify Bank", accountNumber: "VERIFY-0000", routing: "VERIFY", address: "1 Verify Street" };
const values = valuesFor(snapshot, "player", { EUR: bank }, plan.country);
if (!values || values === "missing_bank") throw new Error("The snapshot has no letter values for a EUR account.");
writeFileSync(join(out, "letter.pdf"), await renderLetterPdf(values as Parameters<typeof renderLetterPdf>[0]));
const mail = letterMail({
  to: "vera@example.test", copy: false, baseUrl: "http://localhost:3000", playerName: "Vera Verify", firstName: "Vera", package: plan.package, windows: plan.windows, offerExpiresOn: plan.offer_expires_on, reference: plan.reference,
  issuedOn: snapshot.issuedOn, heldUntil: snapshot.heldUntil, deadlineOn: offerDeadlineDay(snapshot), paymentOption: plan.payment_option, btPriceMinor: plan.bt_price_minor, standardPriceMinor: plan.standard_price_minor, savingMinor: plan.saving_minor,
  splitFirstMinor: plan.split_first_minor, splitSecondMinor: plan.split_second_minor, splitDueDate: plan.split_due_date, firstFundsOn: plan.first_funds_on, schedule: null, pickRequired: plan.second_due_pick_required === 1, ...dueRule(plan),
});
writeFileSync(join(out, "letter-email.html"), mail.html ?? ""); writeFileSync(join(out, "letter-email.txt"), mail.text);
