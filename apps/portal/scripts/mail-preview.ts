/**
 * Writes every portal email as an HTML file for a look in the browser (plan 0069; issue #337: the Black Card). Sends nothing, reads no env file and no database: sample data and
 * http://localhost:3000 links only (scripts/mail-samples.ts, the same list the text-parity test checks).
 *
 *   pnpm --filter @fxp/portal mail:preview      writes the files to /tmp/fxp-mail-preview/ and prints their paths
 *
 * Open them with file:// while `pnpm dev` runs, so the logo (http://localhost:3000/email/futxperform-logo.png) loads. `index.html` lists every email with its subject.
 *
 * It also writes the shared template for the GHL messages (REYNOLD) to docs/email/fxp-email-template.html: GHL merge fields such as {{contact.first_name}} and absolute image
 * addresses on the production portal. That file is committed; docs/email/README.md explains it.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { escapeHtml } from "../src/lib/email-layout";
import { MAIL_SAMPLES, ghlTemplate } from "./mail-samples";

const OUT = process.env.MAIL_PREVIEW_DIR || "/tmp/fxp-mail-preview";

const docs = new URL("../../../docs/email/", import.meta.url);
await mkdir(docs, { recursive: true });
await writeFile(new URL("fxp-email-template.html", docs), `${ghlTemplate()}\n`);
console.log(new URL("fxp-email-template.html", docs).pathname);

await mkdir(OUT, { recursive: true });
for (const sample of MAIL_SAMPLES) {
  const path = join(OUT, sample.file);
  await writeFile(path, sample.mail.html);
  await writeFile(path.replace(/\.html$/, ".txt"), `Subject: ${sample.mail.subject}\n\n${sample.mail.text}\n`);
  console.log(path);
}
const rows = MAIL_SAMPLES.map(sample => `<li><a href="${escapeHtml(sample.file)}">${escapeHtml(sample.design ? `${sample.design}.` : "Not in design:")} ${escapeHtml(sample.mail.subject)}</a> <small>(${sample.to}${sample.off ? ", switched off: never sent" : ""})</small></li>`).join("");
await writeFile(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>FXP email previews</title><body style="font-family:Arial,sans-serif;background:#111;color:#ddd"><h1>FXP email previews</h1><ol>${rows}</ol></body>`);
console.log(`${MAIL_SAMPLES.length} emails written (HTML and text) to ${OUT}; no email was sent.`);
