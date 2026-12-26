import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

/*
 * Issue #603 (R3.1 spec section 1): `mail:preview` writes the bundle the verification skill reads: manifest.json, <id>.html, <id>.txt and the real attached PDFs. The full audit of the
 * bundle is `.agent/skills/fxp-email-r3-verify/check-bundle.mjs`; this test holds the contract.
 */
type Manifest = { version: number; sample: { clubNames: string[] }; emails: { id: string; file: string; to: string; subject: string; off: boolean; address: string; attachments: { name: string; file: string }[] }[] };

test("the preview bundle: manifest, html, text starting with the subject, letter and Welcome Pack PDFs, other addresses from the environment", () => {
  const dir = mkdtempSync(join(tmpdir(), "fxp-preview-"));
  const run = spawnSync("pnpm", ["exec", "tsx", "scripts/mail-preview.ts"], { cwd: join(import.meta.dirname, ".."), encoding: "utf8",
    env: { ...process.env, MAIL_PREVIEW_DIR: dir, MAIL_PREVIEW_TO_PARENT: "someone.else@example.org" } });
  assert.equal(run.status, 0, run.stderr);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  assert.equal(manifest.version, 1);
  assert.ok(manifest.sample.clubNames.length > 0);
  const by = (id: string) => manifest.emails.find(email => email.id === id)!;
  for (const email of manifest.emails) {
    assert.ok(existsSync(join(dir, email.file)), email.id);
    assert.match(readFileSync(join(dir, `${email.id}.txt`), "utf8"), /^Subject: .+\n\n/, email.id);
  }
  const attached = (id: string) => by(id).attachments.map(file => file.name);
  for (const id of ["01-acceptance-letter", "02-acceptance-letter-split", "02-acceptance-letter-custom", "03-acceptance-letter-active", "04-acceptance-letter-parent", "05-acceptance-letter-payer"])
    assert.deepEqual(attached(id), ["FUTXPERFORM-Acceptance-Letter-Christian-Pecson.pdf"], id);
  for (const id of ["27-updated-letter", "27-updated-letter-payer", "27-updated-letter-parent", "x-package-upgraded"]) assert.deepEqual(attached(id), ["FUTXPERFORM-Acceptance-Letter-Christian-Pecson-V2.pdf"], id);
  for (const id of ["16-youre-in", "17-youre-in-parent", "x-parent-set-password"]) assert.deepEqual(attached(id), ["FUTXPERFORM-Welcome-Pack.pdf"], id);
  assert.deepEqual(attached("18-youre-in-payer"), []);
  for (const email of manifest.emails) for (const file of email.attachments) {
    assert.equal(readFileSync(join(dir, file.file)).subarray(0, 5).toString("latin1"), "%PDF-", file.file);
    assert.ok(statSync(join(dir, file.file)).size > 1000, file.file);
  }
  assert.deepEqual(manifest.emails.filter(email => email.off).map(email => email.id).sort(), ["13-card-link-request", "x-welcome-pack", "x-welcome-pack-parent"]);
  assert.ok(by("8-1-offer-ended-parent") && by("8-1-offer-ended-parent-no-reopen") && by("8-2-second-payment-overdue") && by("8-2-second-payment-overdue-payer"));
  assert.ok(by("02-acceptance-letter-split").id.includes("split"));
  assert.equal(by("04-acceptance-letter-parent").address, "someone.else@example.org", "MAIL_PREVIEW_TO_PARENT shows another address");
  assert.equal(by("01-acceptance-letter").address, "player@example.test");
  assert.ok(readFileSync(join(dir, "index.html"), "utf8").includes("someone.else@example.org"));
});
