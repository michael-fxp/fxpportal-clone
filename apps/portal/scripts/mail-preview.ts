/**
 * Writes every portal email as a preview bundle for a look in the browser and for the R3.1 verification skill (plan 0069; issue #337: the Black Card; issue #603: the bundle contract).
 * Sends nothing, reads no env file and no database: sample data and http://localhost:3000 links only (scripts/mail-samples.ts, the same list the text-parity test checks).
 *
 *   pnpm --filter @fxp/portal mail:preview      writes the bundle to /tmp/fxp-mail-preview/ (or MAIL_PREVIEW_DIR) and prints its paths
 *
 * The bundle: `manifest.json` ({ version: 1, sample: { clubNames }, emails: [{ id, file, to, subject, off, address, attachments: [{ name, file }] }] }), `<id>.html` and `<id>.txt` (the text
 * part, starting `Subject: ...` and an empty line) per email, the attached PDFs under `attachments/<id>/` (the Acceptance Letter from the welcome-pdf renderer, the Welcome Pack from
 * the checked-in reference), and `index.html`, a gallery with every email, its subject and its attachments. `.agent/skills/fxp-email-r3-verify/check-bundle.mjs` reads it.
 *
 * `to` is the audience (player, parent, payer, staff or partner), `address` the recipient. The samples use neutral @example.test addresses; MAIL_PREVIEW_TO_PLAYER, MAIL_PREVIEW_TO_PARENT and
 * MAIL_PREVIEW_TO_PAYER show other addresses (in the "to" of the gallery, the manifest and the letter's player table) without committing them.
 *
 * The logo is copied into the bundle (email/futxperform-logo.png), so the HTML files show it from file:// or a static host; buttons still point at http://localhost:3000.
 *
 * It also writes the shared template for the GHL messages (REYNOLD) to docs/email/fxp-email-template.html: GHL merge fields such as {{contact.first_name}} and absolute image
 * addresses on the production portal. That file is committed; docs/email/README.md explains it.
 */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { escapeHtml } from "../src/lib/email-layout";
import { LETTER_FILE_NAME, attachmentsOf } from "./mail-attachments";
import { BASE, MAIL_SAMPLES, SAMPLE_CLUB_NAMES, ghlTemplate } from "./mail-samples";

const OUT = process.env.MAIL_PREVIEW_DIR || "/tmp/fxp-mail-preview";

const docs = new URL("../../../docs/email/", import.meta.url);
await mkdir(docs, { recursive: true });
await writeFile(new URL("fxp-email-template.html", docs), `${ghlTemplate()}\n`);
console.log(new URL("fxp-email-template.html", docs).pathname);

await mkdir(OUT, { recursive: true });
// The logo ships inside the bundle (email/futxperform-logo.png) and the HTML points at it relatively, so the preview shows the logo from file:// or any static host
// (the Netlify preview site) without a running portal.
const LOGO = "email/futxperform-logo.png";
await mkdir(join(OUT, "email"), { recursive: true });
await copyFile(new URL(`../public/${LOGO}`, import.meta.url), join(OUT, LOGO));
const emails = [];
for (const sample of MAIL_SAMPLES) {
  const id = sample.file.replace(/\.html$/, ""), path = join(OUT, sample.file);
  await writeFile(path, sample.mail.html.replaceAll(`${BASE}/${LOGO}`, LOGO));
  await writeFile(join(OUT, `${id}.txt`), `Subject: ${sample.mail.subject}\n\n${sample.mail.text}\n`);
  const attachments = [];
  for (const file of await attachmentsOf(id)) {
    const rel = `attachments/${id}/${file.name}`;
    await mkdir(join(OUT, "attachments", id), { recursive: true });
    await writeFile(join(OUT, rel), file.bytes);
    attachments.push({ name: file.name, file: rel });
  }
  emails.push({ id, file: sample.file, to: sample.to, subject: sample.mail.subject, off: !!sample.off, address: sample.mail.to ?? "", attachments, design: sample.design });
  console.log(path);
}
await writeFile(join(OUT, "manifest.json"), `${JSON.stringify({ version: 1, sample: { clubNames: SAMPLE_CLUB_NAMES }, emails: emails.map(({ design, ...email }) => { void design; return email; }) }, null, 2)}\n`);

const rows = emails.map(email => {
  const files = email.attachments.map(file => `<a href="${escapeHtml(file.file)}">${escapeHtml(file.name)}</a>`).join(", ");
  return `<li><a href="${escapeHtml(email.file)}">${escapeHtml(email.design ? `${email.design}.` : "Not in design:")} ${escapeHtml(email.subject)}</a> <small>(${email.to}${email.off ? ", switched off: never sent" : ""})</small>`
    + `<br><small>To ${escapeHtml(email.address)} · <a href="${escapeHtml(`${email.id}.txt`)}">text part</a>${files ? ` · attached: ${files}` : ""}</small></li>`;
}).join("");
await writeFile(join(OUT, "index.html"), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FUTXPERFORM email previews</title>
<style>body{font-family:Arial,sans-serif;background:#111;color:#ddd;margin:0 auto;padding:24px 16px;max-width:880px}a{color:#c9a050}li{margin:0 0 12px}small{color:#99a}</style>
<body><h1>FUTXPERFORM email previews</h1><p>${emails.length} emails with the same sample data (player Christian Pecson, Lisbon). Switched off emails are kept as templates and never sent. PDFs are attached where the portal attaches them (${escapeHtml(LETTER_FILE_NAME)}, the Welcome Pack).</p><ol>${rows}</ol></body></html>`);
console.log(`${MAIL_SAMPLES.length} emails written (HTML, text, attachments and manifest.json) to ${OUT}; no email was sent.`);
