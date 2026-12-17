#!/usr/bin/env node
// Controls for check-bundle.mjs: a synthetic bundle written to the R3.1 copy must PASS, and each seeded mistake must turn its own check to FAIL (or SKIP without a manifest).
// Usage: node selftest.mjs. Exit 0 when every control holds.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { PDFDocument, StandardFonts } = createRequire(resolve(here, "../../../apps/portal/package.json"))("pdf-lib");

const FOOTER_HTML = "Questions about the portal? onboarding@futxperform.com<br>FUTXPERFORM LTD &middot; Company No. HE 496549 &middot; VAT CY60385486U<br>20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus &middot; <a href=\"https://futxperform.com/pages/privacy-policy\">Privacy Policy</a>";
const FOOTER_TEXT = "Questions about the portal? onboarding@futxperform.com\nFUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy";
const MEMBER = "This link works until 30/11/2026, 23:59 your time. Once your password is set, it takes you to sign in. If the link has expired, choose Send me a new link on the sign in page.";
const PARENT = "This link works until 30/11/2026, 23:59 Christian's time (Lisbon). If the link has expired, choose Send me a new link on the sign in page.";
const PAYER = "This link works until 30/11/2026, 23:59 Christian's time (Lisbon) and stops working once the receipt is uploaded. If the link has expired, email onboarding@futxperform.com for a new one.";
const LOGIN = `${MEMBER} We never send passwords by email.`;

/** One email in the main layout. `button: null` leaves the button out. */
const email = (id, to, { label = "Your program", headline = "Christian, here is your update.", body = [], button = "Open your portal", rows = [], attachments = [], off = false } = {}) => ({ id, to, label, headline, body, button, rows, attachments, off });
const letterRows = total => [["Program", "Two Window"], ["First payment", "€1,600.00 now"], ["Second payment", "€1,000.00 by 28/12/2026"], ["Total", total]];

function baseBundle() {
  return [
    email("01-acceptance-letter", "player", { body: [MEMBER] }),
    email("02-acceptance-letter-split", "player", { body: [MEMBER], rows: letterRows("€2,600.00"), attachments: ["letter"] }),
    email("02-acceptance-letter-custom", "player", { body: [MEMBER], rows: [["Program", "Two Window"], ["Total", "€2,500.00"]] }),
    email("03-acceptance-letter-active", "player", { body: [MEMBER] }),
    email("04-acceptance-letter-parent", "parent", { body: [PARENT] }),
    email("05-acceptance-letter-payer", "payer", { body: [PAYER] }),
    email("06-player-invite", "player", { body: [LOGIN] }),
    email("07-player-invite-guide", "player", { body: [LOGIN] }),
    email("08-set-password", "player", { headline: "Christian, set your password.", body: [LOGIN], button: "Set your password" }),
    email("09-payment-link", "payer", { body: [PAYER], rows: [["Reference", "FXP-2EBA8E"], ["Letter", "FXP-ACC-2026-0042"]] }),
    email("13-card-link-issued", "player", { body: ["As discussed, we've set up a secure card payment of €2,500.00. It covers your program in full and is the same price as bank transfer."] }),
    email("13-card-link-request", "player", { off: true, body: ["A card payment of €2,625.00."] }),
    email("16-youre-in", "player", { attachments: ["welcome"] }),
    email("17-youre-in-parent", "parent", { attachments: ["welcome"] }),
    email("18-youre-in-payer", "payer", { button: null }),
    email("20-cv-approved", "player"),
    email("20-cv-approved-split", "player", { body: ["Once your highlight video is approved and your program is fully paid, we start presenting you to clubs."] }),
    email("22-video-ready-split", "player", { body: ["Once your CV and video are both approved and your program is fully paid, we start presenting you to clubs."] }),
    email("27-updated-letter", "player", { rows: [["Investment", "€2,600.00"]], attachments: ["letter"] }),
    email("27-updated-letter-payer", "payer", { rows: [["Investment", "€2,600.00"]], attachments: ["letter"] }),
    email("27-updated-letter-parent", "parent", { rows: [["Investment", "€2,600.00"]], attachments: ["letter"] }),
    email("28-small-balance", "player", { body: ["To avoid another shortfall, send it in the currency shown on your payment screen and choose the option where you pay the transfer fees (often called OUR)."], rows: [["Due", "€2,500.00"], ["Received", "€2,480.00"], ["Balance", "€20.00"]] }),
    email("28-small-balance-later-payer", "payer", { body: ["To avoid another shortfall, send it in the currency shown on your payment screen and choose the option where you pay the transfer fees (often called OUR)."], rows: [["Due", "€1,000.00"], ["Received", "€950.00"], ["Balance", "€50.00"]] }),
    email("x-parent-set-password", "parent", { body: [`This link works for 30 days. If the link has expired, choose Send me a new link on the sign in page. We never send passwords by email.`], button: "Set your password", attachments: ["welcome"] }),
    email("x-package-upgraded", "player", { body: ["Your program is now Two Window. Your updated Acceptance Letter is attached and replaces the earlier version. Your new price is €2,500.00 in full."], attachments: ["upgrade"] }),
    email("x-welcome-pack", "player", { off: true }),
    email("x-welcome-pack-parent", "parent", { off: true }),
    email("x-cv-failed", "player", { button: "Open your CV" }),
    email("x-onboard-reminder", "player"),
    email("x-onboard-reminder-split", "player", { body: ["Finish your details, CV and highlight footage by 02/12/2026 so your profile is ready. We start presenting you to clubs once your program is fully paid."] }),
    email("x-checkin-due", "player"),
    email("x-checkin-missed", "player"),
    email("x-checkin-final", "player", { body: ["Your next check-in is due now. Send it, or message us in your portal if something has changed."] }),
    email("x-opportunity-alert", "player", { rows: [["Country", "Sweden"], ["League", "Division 2"], ["Reply by", "02/12/2026, 23:59 your time"]] }),
    email("x-opportunity-club-responded", "player"),
    email("x-opportunity-reminder", "player"),
    email("x-unread-message", "player"),
    email("x-staff-flag-check", "staff", { label: "", headline: "Admin check - closer", button: null }),
  ];
}

const esc = value => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function render(mail) {
  const button = mail.button ? `<table><tr><td><!--[if mso]><v:rect></v:rect><![endif]--><!--[if !mso]><!--><a href="http://localhost:3000/x" style="display:inline-block;padding:18px 40px;color:#C9A050">${esc(mail.button)}</a><!--<![endif]--></td></tr></table>` : "";
  const html = `<!doctype html><html><head><title>FUTXPERFORM</title></head><body><img src="http://localhost:3000/logo.png" alt="FUTXPERFORM"><div>FUTXPERFORM</div>`
    + (mail.label ? `<div style="letter-spacing:4px;color:#C9A050;text-transform:uppercase">${esc(mail.label)}</div>` : "") + `<h1 style="font-size:32px">${esc(mail.headline)}</h1>`
    + mail.body.map(line => `<p>${esc(line)}</p>`).join("") + button + (mail.twoButtons ? button : "") + (mail.rows.length ? `<table>${mail.rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table>` : "")
    + (mail.to === "staff" ? "" : `<div>The FUTXPERFORM Team</div><p>${FOOTER_HTML}</p>`) + "</body></html>";
  const text = [mail.headline, ...mail.body, ...(mail.button ? [`${mail.button}: http://localhost:3000/x`] : []), mail.rows.map(([k, v]) => `${k}: ${v}`).join("\n"), ...(mail.to === "staff" ? [] : ["The FUTXPERFORM Team", FOOTER_TEXT])].filter(Boolean).join("\n\n");
  return { html, text };
}

async function pdf(lines) {
  const doc = await PDFDocument.create(), page = doc.addPage(), font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line, index) => page.drawText(line, { x: 40, y: 760 - index * 20, size: 12, font }));
  return doc.save();
}
const PDFS = { letter: ["Acceptance Letter", "Program Two Window", "Investment EUR 2,600.00"], upgrade: ["Acceptance Letter", "Program Two Window", "Investment EUR 2,500.00"], welcome: ["Welcome Pack"] };

async function writeBundle(dir, emails, { pdfs = PDFS, manifest = true, clubNames = ["Hammarby"] } = {}) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "attachments"), { recursive: true });
  const entries = [];
  for (const mail of emails) {
    const { html, text } = render(mail);
    writeFileSync(join(dir, `${mail.id}.html`), html);
    writeFileSync(join(dir, `${mail.id}.txt`), `Subject: ${mail.headline}\n\n${text}\n`);
    const attachments = [];
    for (const kind of mail.attachments) {
      const file = `attachments/${mail.id}-${kind}.pdf`;
      writeFileSync(join(dir, file), await pdf(pdfs[kind]));
      attachments.push({ name: kind === "welcome" ? "FUTXPERFORM-Welcome-Pack.pdf" : "FUTXPERFORM-Acceptance-Letter.pdf", file });
    }
    entries.push({ id: mail.id, file: `${mail.id}.html`, to: mail.to, subject: mail.headline, off: mail.off, attachments });
  }
  if (manifest) writeFileSync(join(dir, "manifest.json"), JSON.stringify({ version: 1, sample: { clubNames }, emails: entries }, null, 2));
}

function check(dir) {
  const json = join(dir, "..", `${dir.split("/").pop()}.json`);
  const run = spawnSync(process.execPath, [join(here, "check-bundle.mjs"), dir, "--json", json], { encoding: "utf8" });
  if (run.status === 3) throw new Error(run.stderr || run.stdout);
  const report = JSON.parse(readFileSync(json, "utf8"));
  return { status: run.status, verdict: report.verdict, results: Object.fromEntries(report.checks.map(row => [row.id, row.result])) };
}

const edit = (emails, id, change) => emails.map(mail => (mail.id === id ? { ...mail, ...change(mail) } : mail));
const MUTANTS = [
  ["old footer", "footer", emails => emails, { footer: true }],
  ["x- email without its gold label", "x-emails", emails => edit(emails, "x-checkin-due", () => ({ label: "" }))],
  ["two buttons", "layout", emails => edit(emails, "18-youre-in-payer", () => ({ button: "Open your portal", twoButtons: true }))],
  ["headline without a full stop", "headline", emails => edit(emails, "x-unread-message", () => ({ headline: "Hi Christian" }))],
  ["MY button", "button-your", emails => edit(emails, "x-cv-failed", () => ({ button: "Open my CV" }))],
  ["ISO date", "dates", emails => edit(emails, "01-acceptance-letter", mail => ({ body: [...mail.body, "Due 2026-12-02."] }))],
  ["12 hour time", "times", emails => edit(emails, "01-acceptance-letter", mail => ({ body: [...mail.body, "Pay by 11:59 pm."] }))],
  ["parent told \"your time\"", "zone-wording", emails => edit(emails, "04-acceptance-letter-parent", mail => ({ body: [...mail.body, "Pay by 02/12/2026, 23:59 your time."] }))],
  ["help@futxperform.example", "no-help-example", emails => edit(emails, "x-parent-set-password", mail => ({ body: [...mail.body, "Questions? help@futxperform.example"] }))],
  ["closer", "no-closer", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "Your closer contacts you."] }))],
  ["admin", "no-admin", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "An admin checks it."] }))],
  ["FXP as a word", "no-fxp", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "Your FXP CV is ready."] }))],
  ["locked", "no-locked", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "Onboarding is now locked."] }))],
  ["raw IANA zone", "no-iana-zone", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "Due 02/12/2026, 23:59 your time, Europe/Lisbon."] }))],
  ["spaced hyphen", "no-dash", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "Finish it - today."] }))],
  ["em dash", "no-dash", emails => edit(emails, "x-onboard-reminder", mail => ({ body: [...mail.body, "Finish it—today."] }))],
  ["payer given the player recovery line", "link-lines", emails => edit(emails, "05-acceptance-letter-payer", () => ({ body: [MEMBER] }))],
  ["24 hour link life", "link-lines", emails => edit(emails, "06-player-invite", () => ({ body: [`This link expires in 24 hours. ${LOGIN}`] }))],
  ["no passwords line", "no-passwords-line", emails => edit(emails, "08-set-password", () => ({ body: [MEMBER] }))],
  ["club name", "no-club-names", emails => edit(emails, "x-opportunity-alert", mail => ({ body: [...mail.body, "Hammarby wants you."] }))],
  ["split Investment €2,500.00", "split-letter-email", emails => edit(emails, "27-updated-letter-payer", () => ({ rows: [["Investment", "€2,500.00"]] }))],
  ["no Total row", "total-rows", emails => edit(emails, "02-acceptance-letter-custom", () => ({ rows: [] }))],
  ["split PDF at 2,500.00", "split-letter-pdf", emails => emails, { pdfs: { ...PDFS, letter: ["Investment EUR 2,500.00"] } }],
  ["upgrade letter not attached", "upgrade-pdf", emails => edit(emails, "x-package-upgraded", () => ({ attachments: [] }))],
  ["upgrade PDF still One Window", "upgrade-pdf", emails => emails, { pdfs: { ...PDFS, upgrade: ["Program One Window", "Investment EUR 1,600.00"] } }],
  ["upgrade email keeps the old letter", "upgrade-email", emails => edit(emails, "x-package-upgraded", () => ({ body: ["Your Acceptance Letter stays as it was. Two Window €2,500.00."] }))],
  ["28 within tolerance", "tolerance", emails => edit(emails, "28-small-balance", mail => ({ rows: [["Due", "€2,500.00"], ["Received", "€2,486.00"]], body: mail.body }))],
  ["card fee", "card", emails => edit(emails, "13-card-link-issued", () => ({ body: ["A secure card payment of €2,625.00."] }))],
  ["card request sent", "card", emails => edit(emails, "13-card-link-request", () => ({ off: false }))],
  ["split line missing", "split-outreach", emails => edit(emails, "22-video-ready-split", () => ({ body: [] }))],
  ["guarantee line on by default", "checkin-final", emails => edit(emails, "x-checkin-final", () => ({ body: ["Under the Program Terms (clause 4), missing two check-ins in a row ends your program guarantee."] }))],
  ["Welcome Pack on 18", "welcome-pack", emails => edit(emails, "18-youre-in-payer", () => ({ attachments: ["welcome"] }))],
  ["x-welcome-pack sent", "welcome-pack", emails => edit(emails, "x-welcome-pack", () => ({ off: false }))],
];

const root = join(tmpdir(), "fxp-r3-selftest");
let failed = 0;
const expect = (label, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `: ${got}`}`); if (!ok) failed++; };

await writeBundle(join(root, "good"), baseBundle());
const good = check(join(root, "good"));
expect("synthetic R3.1 bundle passes", good.verdict === "PASS" && good.status === 0, JSON.stringify(Object.entries(good.results).filter(([, value]) => value !== "PASS")));

for (const [label, checkId, mutate, options = {}] of MUTANTS) {
  const dir = join(root, label.replace(/\W+/g, "-"));
  let emails = mutate(baseBundle());
  await writeBundle(dir, emails, options);
  if (options.footer) for (const mail of emails) for (const ext of ["html", "txt"]) { const path = join(dir, `${mail.id}.${ext}`); writeFileSync(path, readFileSync(path, "utf8").replace(/FUTXPERFORM LTD (·|&middot;) Company No\. HE 496549 (·|&middot;) VAT CY60385486U/, "FUTXPERFORM LTD, Limassol, Cyprus")); }
  const got = check(dir);
  expect(`${label} -> ${checkId} FAIL`, got.results[checkId] === "FAIL" && got.status === 1, `${checkId}=${got.results[checkId]}, exit ${got.status}`);
}

// Without a manifest an email cannot be marked off, so a generator leaves switched-off templates out.
await writeBundle(join(root, "no-manifest"), baseBundle().filter(mail => !mail.off), { manifest: false });
const bare = check(join(root, "no-manifest"));
expect("no manifest -> PDF checks SKIP, verdict INCOMPLETE", bare.results["split-letter-pdf"] === "SKIP" && bare.results["upgrade-pdf"] === "SKIP" && bare.verdict === "INCOMPLETE" && bare.status === 2, JSON.stringify(bare));

// check-staging.mjs --fixtures: every test player builds from the current seed shapes with no seed token left, under the r3verify prefix, and the link slot is invited
// (a staff resend of the login link needs an account with no password set).
const portal = resolve(here, "../../../apps/portal");
const fixtures = spawnSync(join(portal, "node_modules/.bin/tsx"), [join(here, "fixtures.mts")], { cwd: portal, encoding: "utf8", env: { ...process.env, R3_PASSWORD: "selftest-password-0123456789" } });
const built = fixtures.status === 0 ? JSON.parse(fixtures.stdout) : null;
expect("fixtures build every slot from the seed", !!built && built.slots.length === 7 && Object.values(built.create).every(sql => !/seed|example\.test/i.test(sql) && /r3verify/.test(sql))
  && /'player', 'invited'/.test(built.create.link) && !/'player', 'invited'/.test(built.create.card), fixtures.stderr.split("\n").find(Boolean) ?? "");

console.log(failed ? `${failed} control(s) failed.` : "All controls hold.");
process.exit(failed ? 1 : 0);
