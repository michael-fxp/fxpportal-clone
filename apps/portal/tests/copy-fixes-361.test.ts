import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { cardDeclinedMail, invoiceMail, letterLines, offerEndedMail, offerReopenedMail, payerReminderMail } from "../src/lib/payment-flow-mail";
import type { ReminderKind } from "../src/lib/payment-flow-mail";
import { CARD_DECLINE_REASONS } from "../src/lib/card-decline";
import { planActionSchema } from "../src/lib/payment-plan";
import { deadlineDateText, deadlineText } from "../src/lib/letter-fields";
import { playerDate } from "../src/lib/dates";

/* Issue #361 (R2 §3): the letter and email copy fixes left after Black Card. */

const APPS = join(import.meta.dirname, "..", "..");
const BASE = "https://portal.test";
/** Every source file under apps/ (no tests, no dependencies, no build output). */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".next", ".open-next", ".wrangler", "dist", "tests", "e2e", "test-results", "playwright-report"].includes(name) || name.startsWith(".")) continue;
    const path = join(dir, name), stat = statSync(path);
    if (stat.isDirectory()) sources(path, out);
    else if (/\.(ts|tsx|html|md)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

test("no letter or email text in apps/ says \"accept the Terms of Service\" (tests excluded)", () => {
  const hits = sources(APPS).filter(path => /accept the Terms of Service/i.test(readFileSync(path, "utf8")));
  assert.deepEqual(hits, []);
  assert.ok(!letterLines({ playerName: "Ana Silva", package: "one_window", windows: "January 2027", offerExpiresOn: "2026-11-30", reference: "FXP-TEST01", paymentOption: "full", btPriceMinor: 250000, standardPriceMinor: 250000, savingMinor: 0 } as Parameters<typeof letterLines>[0])
    .join(" ").includes("Terms of Service"), "the plain letter's Next steps");
});

test("card declined: a reason from the fixed list; the email has only its sentence, never the admin's note", () => {
  assert.equal(planActionSchema.safeParse({ action: "decline_card", reason: "Use a Wise transfer" }).success, false, "free text is not a reason");
  assert.equal(planActionSchema.safeParse({ action: "decline_card", reason: "" }).success, false);
  for (const reason of CARD_DECLINE_REASONS) {
    const parsed = planActionSchema.safeParse({ action: "decline_card", reason: reason.value, note: "Use a Wise transfer" });
    assert.ok(parsed.success, reason.value);
    const mail = cardDeclinedMail({ to: "p@example.test", playerName: "Ana Silva", reason: reason.value, baseUrl: BASE });
    assert.ok(mail.text.includes(reason.sentence), reason.value);
    assert.ok(!/Wise/.test(mail.text) && !/Wise/.test(mail.html), "the note is never in the email");
    assert.ok(!mail.text.includes(reason.label) || reason.label === reason.sentence, "the staff label is not the player's sentence");
  }
});

test("the invoice email thanks the recipient by first name, never the full or legal name", () => {
  const attachment = { filename: "x.pdf", content: "" };
  const mail = invoiceMail({ to: "a@example.test", name: "Alex Morgan Reyes", invoiceNumber: "INV-1", amount: "€2,500.00", baseUrl: BASE, attachment });
  assert.ok(mail.text.startsWith("Thank you, Alex.") || mail.text.includes("Thank you, Alex.\n"), mail.text.slice(0, 80));
  assert.ok(!mail.text.includes("Alex Morgan") && !mail.html.includes("Alex Morgan"));
  assert.ok(invoiceMail({ to: "a@example.test", name: "", invoiceNumber: null, amount: "€1.00", baseUrl: BASE, attachment }).text.includes("Thank you."));
});

const MONTHS = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/;

test("every date in the payment emails reads DD/MM/YYYY: the payer reminders' held until and due lines, offer ended and reopened", () => {
  const kinds: ReminderKind[] = ["1d", "3d", "expiry", "second_7d", "second_1d"];
  for (const kind of kinds) for (const payer of [true, false]) for (const today of [undefined, "2026-11-30"]) {
    const mail = payerReminderMail({ to: "p@example.test", kind, playerName: "Pia Payer", payer, amount: "€1,250.00", date: "2026-11-30", baseUrl: BASE, today, reference: "FXP-7K2Q9M", program: "Two Window",
      deadline: kind.startsWith("second_") ? undefined : deadlineDateText(Date.parse("2026-11-30T23:59:00Z"), "UTC") });
    const text = `${mail.subject}\n${mail.text}`;
    assert.ok(text.includes("30/11/2026"), `${kind}: ${text}`);
    assert.doesNotMatch(text, MONTHS, `${kind}: ${text}`);
  }
  const held = payerReminderMail({ to: "p@example.test", kind: "expiry", playerName: "Pia Payer", payer: false, amount: "€1,250.00", date: "2026-11-30", baseUrl: BASE, today: "2026-11-30" });
  assert.ok(held.text.includes("held until the end of today, 30/11/2026."), held.text);
  const ended = offerEndedMail({ to: "p@example.test", playerName: "Pia", copy: false, endedOn: playerDate("2026-11-30"), canReopen: true, city: "Lisbon", baseUrl: BASE });
  assert.ok(ended.text.includes("ended on 30/11/2026"));
  const reopened = offerReopenedMail({ to: "p@example.test", playerName: "Pia", copy: false, deadline: deadlineText(Date.parse("2026-12-01T23:59:00Z"), "UTC", "player", playerDate), deadlineOn: "2026-12-01", amount: "€1.00", baseUrl: BASE });
  assert.ok(reopened.text.includes("before 01/12/2026, 23:59 your time."), reopened.text);
  assert.doesNotMatch(`${ended.text}\n${reopened.text}`, MONTHS);
});
