#!/usr/bin/env node
// R3.1 email checks over a rendered preview bundle (a folder or an https URL). Section 3 rules for every player, parent and payer email, and the email side of Section 9.
// Usage: node check-bundle.mjs <dir|url> [--json <file>]. Exit 0 PASS, 1 FAIL, 2 INCOMPLETE (a check could not run), 3 usage or load error. Contract: SKILL.md.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AUDIENCES = new Set(["player", "parent", "payer"]);
const X_EMAILS = ["x-parent-set-password", "x-package-upgraded", "x-welcome-pack", "x-welcome-pack-parent", "x-cv-failed", "x-onboard-reminder", "x-checkin-due", "x-checkin-missed",
  "x-checkin-final", "x-opportunity-alert", "x-opportunity-club-responded", "x-opportunity-reminder", "x-unread-message"];
const SWITCHED_OFF = ["13-card-link-request", "x-welcome-pack", "x-welcome-pack-parent"];
const FOOTER = ["Questions about the portal? onboarding@futxperform.com", "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U",
  "20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy"];
const SIGN_OFF = "The FUTXPERFORM Team";
const GOLD = "#c9a050";
const RECOVERY = { member: "If the link has expired, choose Send me a new link on the sign in page.", payer: /If (?:the link|it) has expired, email onboarding@futxperform\.com for a new one\./ };
const NO_PASSWORDS = "We never send passwords by email.";
const SPLIT_LINES = {
  "20-": "Once your highlight video is approved and your program is fully paid, we start presenting you to clubs.",
  "22-": "Once your CV and video are both approved and your program is fully paid, we start presenting you to clubs.",
  "x-onboard-reminder": "We start presenting you to clubs once your program is fully paid.",
};
const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)";
const CLUB_TOKENS = /\b(?:FC|CF|AFC|SC|IF|IFK|FF|BK|FK|IK|SK|AIK|CD|UD|SV|VfB|VfL|United|Athletic|Sporting|Rovers|Wanderers|Hotspur|Albion|Calcio|Futebol|Clube)\b/;

// ---------- loading ----------

const isUrl = value => /^https?:\/\//i.test(value);
const download = async (url) => { const res = await fetch(url); return res.ok ? Buffer.from(await res.arrayBuffer()) : null; };

/** A URL bundle is copied to a temp folder first, so the checks only ever read local files. */
async function fetchBundle(base) {
  const root = base.endsWith("/") ? base : `${base}/`;
  const dir = join(tmpdir(), `fxp-r3-bundle-${createHash("sha1").update(root).digest("hex").slice(0, 10)}`);
  mkdirSync(dir, { recursive: true });
  const save = async (rel) => { const bytes = await download(new URL(rel, root).href); if (!bytes) return false; mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), bytes); return true; };
  const manifest = await download(new URL("manifest.json", root).href);
  if (manifest) {
    writeFileSync(join(dir, "manifest.json"), manifest);
    for (const email of JSON.parse(manifest.toString("utf8")).emails ?? []) {
      await save(email.file ?? `${email.id}.html`);
      await save(email.text ?? `${email.id}.txt`);
      for (const file of email.attachments ?? []) if (file.file) await save(file.file);
    }
    return dir;
  }
  const index = (await download(root))?.toString("utf8") ?? "";
  writeFileSync(join(dir, "index.html"), index);
  const pages = [...new Set([...index.matchAll(/href="([^"#?]+\.html)"/g)].map(match => match[1]).filter(href => !/^https?:/i.test(href) && basename(href) !== "index.html"))];
  for (const page of pages) { await save(page); await save(page.replace(/\.html$/, ".txt")); }
  return dir;
}

const read = path => (existsSync(path) ? readFileSync(path, "utf8") : null);

/** Fallback when a bundle has no manifest: the audience from mail-preview's index (`<small>(player)</small>`), else from the file name. */
function guessAudience(id, indexTo) {
  if (indexTo[id]) return indexTo[id];
  if (/^(3[1-4]-|x-reviewer-|x-staff-flag-)/.test(id)) return "staff";
  if (id === "x-partner-invite") return "partner";
  if (/-payer(-|$)/.test(id) || /^0[59]-/.test(id)) return "payer";
  if (/-parent(-|$)/.test(id) || id === "x-parent-set-password") return "parent";
  return "player";
}

function splitText(raw) {
  if (raw == null) return { subject: null, text: null };
  const match = raw.match(/^Subject: (.*)\r?\n\r?\n/);
  return match ? { subject: match[1], text: raw.slice(match[0].length) } : { subject: null, text: raw };
}

function loadBundle(dir) {
  const manifestRaw = read(join(dir, "manifest.json"));
  const excluded = [];
  if (manifestRaw) {
    const manifest = JSON.parse(manifestRaw);
    const emails = (manifest.emails ?? []).map(entry => {
      const html = read(join(dir, entry.file ?? `${entry.id}.html`)), parts = splitText(read(join(dir, entry.text ?? `${entry.id}.txt`)));
      return { id: entry.id, to: entry.to, off: entry.off === true, subject: entry.subject ?? parts.subject, html, text: parts.text,
        attachments: (entry.attachments ?? []).map(file => ({ name: file.name, path: file.file ? join(dir, file.file) : null })), attachmentsKnown: true };
    });
    return { mode: "manifest", emails, excluded, clubNames: manifest.sample?.clubNames ?? [] };
  }
  const index = read(join(dir, "index.html")) ?? "";
  const htmlFiles = existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith(".html") && name !== "index.html") : [];
  if (htmlFiles.length) {
    const indexTo = Object.fromEntries([...index.matchAll(/<a href="([^"]+)\.html">[\s\S]*?<small>\((\w+)\)<\/small>/g)].map(match => [match[1], match[2]]));
    const emails = [];
    for (const file of htmlFiles.sort()) {
      const id = file.replace(/\.html$/, "");
      if (id.startsWith("z-")) { excluded.push(`${id} (hostile-input fixture)`); continue; }
      const parts = splitText(read(join(dir, `${id}.txt`)));
      emails.push({ id, to: guessAudience(id, indexTo), off: false, subject: parts.subject, html: read(join(dir, file)), text: parts.text, attachments: [], attachmentsKnown: false });
    }
    return { mode: "files", emails, excluded, clubNames: [] };
  }
  // The reviewed R3 site: an image gallery. Subjects and audiences are readable; bodies are screenshots, so body checks cannot pass.
  const cards = [...index.matchAll(/<article class="card" data-role="(\w+)"[\s\S]*?<p class="subj">([^<]*)<\/p>[\s\S]*?<img src="images\/([^"]+)\.png"/g)];
  const decode = value => value.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return { mode: cards.length ? "gallery" : "empty", emails: cards.map(match => ({ id: match[3], to: match[1], off: false, subject: decode(match[2]), html: null, text: null, attachments: [], attachmentsKnown: false })), excluded, clubNames: [] };
}

// ---------- text helpers ----------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", euro: "€", hellip: "…" };
function htmlText(html) {
  if (!html) return null;
  return html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h1|tr|td|li|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "").replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, name) => name[0] === "#" ? String.fromCodePoint(parseInt(name.slice(1).replace(/^x/i, ""), name[1].toLowerCase() === "x" ? 16 : 10)) : ENTITIES[name.toLowerCase()] ?? all)
    .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
}
const stripLinks = value => value.replace(/\b(?:https?|mailto):[^\s<>"')]+/gi, " ");
const oneLine = value => value.replace(/\s+/g, " ").trim();
const hasBody = email => email.html != null || email.text != null;
/** Everything a reader sees: subject, text part, visible HTML text. Links removed. */
const copyOf = email => stripLinks([email.subject ?? "", email.text ?? "", htmlText(email.html) ?? ""].join("\n"));
const snippet = (text, index, length) => oneLine(text.slice(Math.max(0, index - 30), index + length + 30));
const firstHit = (text, regex) => { const match = regex.exec(text); return match ? snippet(text, match.index, match[0].length) : null; };
const headline = email => { const match = email.html?.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i); return match ? oneLine(htmlText(match[1])) : null; };
const buttons = email => [...(email.html ?? "").matchAll(/<a\b[^>]*style="[^"]*display:\s*inline-block[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)].map(match => oneLine(htmlText(match[1])));
const rowValue = (email, label) => { const match = (email.text ?? htmlText(email.html) ?? "").match(new RegExp(`^${label}:? *(.+)$`, "mi")); return match ? match[1].trim() : null; };
const euros = value => (value ? Number(value.replace(/[^\d.]/g, "")) : NaN);

let pdfReader;
function pdfText(path) {
  if (!path || !existsSync(path)) return null;
  const run = spawnSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" });
  if (!run.error && run.status === 0) return run.stdout;
  pdfReader ??= (() => {
    try {
      const portal = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps/portal");
      const fromDs = createRequire(join(portal, "../shared/design-system/package.json"));
      return createRequire(fromDs.resolve("react-pdf")).resolve("pdfjs-dist/legacy/build/pdf.mjs");
    } catch { return null; }
  })();
  return pdfReader ? { pdfjs: pdfReader, path } : null;
}
async function pdfString(path) {
  const got = pdfText(path);
  if (got == null || typeof got === "string") return got;
  const pdfjs = await import(got.pdfjs);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
  let out = "";
  for (let page = 1; page <= doc.numPages; page++) out += (await (await doc.getPage(page)).getTextContent()).items.map(item => item.str).join(" ") + "\n";
  return out;
}

// ---------- checks ----------
// Each check returns { fail: [{id, detail}], skip: [{id, reason}], na?: reason }. FAIL beats SKIP beats PASS; NA does not block.

const result = () => ({ fail: [], skip: [] });
const audited = emails => emails.filter(email => AUDIENCES.has(email.to) && !email.off);
const byId = (emails, id) => emails.find(email => email.id === id);
const matching = (emails, test) => emails.filter(email => test(email.id));

/**
 * A per-email rule over the copy. An email without a body is SKIP, unless the subject alone already breaks a "never" rule. `needsBody`: a rule about something that must be
 * present, which a subject can never prove missing.
 */
const perEmail = (test, needsBody = false) => (bundle) => {
  const out = result();
  for (const email of audited(bundle.emails)) {
    const detail = needsBody && !hasBody(email) ? null : test(email);
    if (detail) out.fail.push({ id: email.id, detail });
    else if (!hasBody(email)) out.skip.push({ id: email.id, reason: "no email body in bundle" });
  }
  return out;
};
const banned = (regex, prepare = text => text) => perEmail(email => firstHit(prepare(copyOf(email)), new RegExp(regex.source, regex.flags.replace("g", ""))));

/** 3.1 layout. `exactButton`: the 13 x- emails need one button; elsewhere at most one, because the spec keeps some emails without one (21, 8.1 no reopen). */
function layoutProblems(email, exactButton = false) {
  if (!email.html) return null;
  const problems = [];
  if (!/<img\b[^>]*alt="FUTXPERFORM"/i.test(email.html)) problems.push("no logo");
  const label = email.html.match(new RegExp(`<(div|p|span|td)\\b[^>]*color:\\s*${GOLD}[^>]*>([^<]*)<\\/\\1>\\s*<h1\\b`, "i"));
  if (!label || !label[2].trim()) problems.push("no gold label before the headline");
  const h1 = (email.html.match(/<h1\b/gi) ?? []).length;
  if (h1 !== 1) problems.push(`${h1} headlines`);
  const count = buttons(email).length;
  if (count > 1 || (exactButton && count !== 1)) problems.push(`${count} buttons`);
  if (!(htmlText(email.html) ?? "").includes(SIGN_OFF)) problems.push(`no "${SIGN_OFF}"`);
  return problems.length ? problems.join(", ") : null;
}

function footerProblem(email) {
  const parts = [];
  if (email.text != null) {
    const lines = email.text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const at = lines.indexOf(FOOTER[0]);
    if (at < 0 || lines[at + 1] !== FOOTER[1] || !lines[at + 2]?.startsWith(FOOTER[2])) parts.push(`text part: ${oneLine(lines.slice(at < 0 ? -3 : at, at < 0 ? undefined : at + 3).join(" / "))}`);
  }
  if (email.html != null) {
    const visible = oneLine(htmlText(email.html));
    if (!visible.includes(FOOTER.join(" "))) parts.push(`HTML: ${visible.slice(visible.lastIndexOf("Questions about the portal") >= 0 ? visible.lastIndexOf("Questions about the portal") : -120)}`);
  }
  return parts.length ? parts.join(" | ").slice(0, 300) : null;
}

function datesProblem(email) {
  const text = copyOf(email);
  const iso = firstHit(text, /\b\d{4}-\d{2}-\d{2}\b/);
  if (iso) return `ISO date: ${iso}`;
  for (const match of text.matchAll(/\b\d{1,4}[/.]\d{1,2}[/.]\d{1,4}\b/g)) {
    const [d, m] = match[0].split(/[/.]/).map(Number);
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(match[0]) || d < 1 || d > 31 || m < 1 || m > 12) return `not DD/MM/YYYY: ${snippet(text, match.index, match[0].length)}`;
  }
  return firstHit(text, new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\b|\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\d)`)) ?? null;
}

function timesProblem(email) {
  const text = copyOf(email);
  return firstHit(text, /\b\d{1,2}(?:[:.]\d{2})?\s?(?:am|pm|a\.m\.|p\.m\.)(?![a-z])/i) ?? firstHit(text, /\b(?:2[4-9]|[3-9]\d):[0-5]\d\b/);
}

function zoneWordingProblem(email) {
  const text = copyOf(email);
  for (const match of text.matchAll(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g)) {
    const rest = text.slice(match.index).split(/\n|\.(?:\s|$)/)[0];
    const ok = email.to === "player" ? /your time/.test(rest) : /\S's time \([^)]+\)/.test(rest);
    if (!ok) return `${email.to}: ${snippet(text, match.index, match[0].length)}`;
  }
  return null;
}

const FXP_REFERENCE = /\bFXP-(?=[A-Za-z0-9-]*\d)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g;

const LOGIN_IDS = id => /^0[678]-/.test(id) || id === "x-parent-set-password";
const MEMBER_LINK_IDS = id => /^0[1-4]-/.test(id) || LOGIN_IDS(id);
const PAYER_LINK_IDS = id => /^0[59]-/.test(id);

function linkLinesProblem(email) {
  const text = oneLine(copyOf(email));
  const memberLine = text.includes(RECOVERY.member), payerLine = RECOVERY.payer.test(text);
  const mentionsLink = /\bexpir(?:e|es|ed|y)\b|\blink (?:works|stays valid)/i.test(text);
  const needsMember = MEMBER_LINK_IDS(email.id) || (mentionsLink && email.to !== "payer");
  const needsPayer = PAYER_LINK_IDS(email.id) || (mentionsLink && email.to === "payer");
  const has = text.match(/[^.]*\bexpired\b[^.]*\./i)?.[0].trim(), said = has ? `; has "${has}"` : "";
  if (needsMember && !memberLine) return `no player or parent recovery line${said}`;
  if (needsPayer && !payerLine) return `no payer recovery line${said}`;
  if (email.to === "payer" && memberLine) return "payer email has the player and parent recovery line";
  if (email.to !== "payer" && payerLine) return "player or parent email has the payer recovery line";
  const day = firstHit(text, /\b(?:24|48) hours?\b[^.]*\b(?:link|expire)|\b(?:link|expire)[^.]*\b24 hours?\b/i);
  if (day) return `link life below the 72 hour floor: ${day}`;
  return null;
}

const CHECKS = [
  { id: "footer", ref: "3.2", rule: "Footer is exactly the three 3.2 lines", run: perEmail(email => hasBody(email) ? footerProblem(email) : null) },
  { id: "layout", ref: "3.1", rule: "Main layout: logo, gold label, one headline, at most one button, sign-off", run: perEmail(email => layoutProblems(email)) },
  { id: "x-emails", ref: "3.1, 6", rule: "All 13 x- emails present (welcome packs off) in the main layout with exactly one button", run: bundle => {
    const out = result();
    for (const base of X_EMAILS.filter(id => !SWITCHED_OFF.includes(id))) {
      const found = bundle.emails.filter(email => email.id === base || (email.id.startsWith(`${base}-`) && !X_EMAILS.some(other => other !== base && other.length > base.length && email.id.startsWith(other))));
      if (!found.length) { out.fail.push({ id: base, detail: "not in bundle" }); continue; }
      for (const email of found) { const problem = layoutProblems(email, true); if (problem) out.fail.push({ id: email.id, detail: problem }); else if (!email.html) out.skip.push({ id: email.id, reason: "no HTML" }); }
    }
    return out;
  } },
  { id: "headline", ref: "3.1", rule: "Headline ends with a full stop", run: perEmail(email => { const text = headline(email); return text != null && !/\.$/.test(text) && !/^\d{6}$/.test(text) ? text : null; }) },
  { id: "button-your", ref: "3.1", rule: "Buttons say YOUR, never MY", run: perEmail(email => buttons(email).find(label => /\bmy\b/i.test(label)) ?? null) },
  { id: "dates", ref: "3.1", rule: "Every date is DD/MM/YYYY", run: perEmail(datesProblem) },
  { id: "times", ref: "3.1", rule: "Times are 24 hour", run: perEmail(timesProblem) },
  { id: "zone-wording", ref: "3.3", rule: "Player times say \"your time\"; parent and payer times say \"{name}'s time ({city})\"", run: perEmail(zoneWordingProblem) },
  { id: "no-help-example", ref: "6.1, 9", rule: "No help@futxperform.example", run: perEmail(email => firstHit([email.subject, email.text, email.html].join("\n"), /help@futxperform\.example/i)) },
  { id: "no-closer", ref: "3.1, 9", rule: "No \"closer\"", run: banned(/\bclosers?\b/i) },
  { id: "no-admin", ref: "3.1, 9", rule: "No \"admin\"", run: banned(/\badmins?\b/i) },
  { id: "no-fxp", ref: "3.1, 9", rule: "No \"FXP\" as a word (reference codes such as FXP-2EBA8E are data, exempt)", run: banned(/\bFXP\b/i, text => text.replace(FXP_REFERENCE, " ")) },
  { id: "no-locked", ref: "3.1, 9", rule: "No \"locked\"", run: banned(/\blocked\b/i) },
  { id: "no-iana-zone", ref: "3.3, 9", rule: "No raw time zone code (Region/City)", run: banned(/\b(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Z][A-Za-z_+-]+/) },
  { id: "no-dash", ref: "3.1, 9", rule: "No dash or em dash used as punctuation", run: banned(/\s[-–—]\s|[–—]|^\s*-\s/m) },
  { id: "link-lines", ref: "4.4, 9", rule: "Link lines: player and parent vs payer recovery line, no link life under 72 hours", run: perEmail(linkLinesProblem, true) },
  { id: "no-passwords-line", ref: "4.4", rule: "\"We never send passwords by email.\" on login emails (06, 07, 08, x-parent-set-password)", run: bundle => {
    const out = result();
    for (const email of audited(bundle.emails).filter(item => LOGIN_IDS(item.id))) {
      if (!hasBody(email)) out.skip.push({ id: email.id, reason: "no email body in bundle" });
      else if (!oneLine(copyOf(email)).includes(NO_PASSWORDS)) out.fail.push({ id: email.id, detail: firstHit(copyOf(email), /[^.\n]*passwords[^.\n]*\./i) ?? "line missing" });
    }
    if (!audited(bundle.emails).some(item => LOGIN_IDS(item.id))) out.fail.push({ id: "06/07/08/x-parent-set-password", detail: "no login email in bundle" });
    return out;
  } },
  { id: "no-club-names", ref: "6.9", rule: "No club names in opportunity emails", run: bundle => {
    const out = result();
    const emails = audited(bundle.emails).filter(email => email.id.startsWith("x-opportunity-"));
    for (const email of emails) {
      if (!hasBody(email)) { out.skip.push({ id: email.id, reason: "no email body in bundle" }); continue; }
      const text = copyOf(email), name = bundle.clubNames.find(club => text.includes(club));
      const hit = name ? `sample club "${name}"` : firstHit(text, CLUB_TOKENS);
      if (hit) out.fail.push({ id: email.id, detail: hit });
    }
    if (!emails.length) out.fail.push({ id: "x-opportunity-*", detail: "no opportunity email in bundle" });
    return out;
  } },
  { id: "split-letter-email", ref: "4.1, 9", rule: "Split letter emails (02 split, 27 x3) show €2,600.00; no Investment or Total of €2,500.00", run: bundle => {
    const out = result();
    for (const id of ["02-acceptance-letter-split", "27-updated-letter", "27-updated-letter-payer", "27-updated-letter-parent"]) {
      const email = byId(bundle.emails, id);
      if (!email) { out.fail.push({ id, detail: "not in bundle" }); continue; }
      if (!hasBody(email)) { out.skip.push({ id, reason: "no email body in bundle" }); continue; }
      const text = copyOf(email), wrong = firstHit(text, /\b(?:Investment|Total)\b:?\s*€2,500\.00/);
      if (wrong) out.fail.push({ id, detail: wrong });
      else if (!text.includes("€2,600.00")) out.fail.push({ id, detail: "no €2,600.00" });
    }
    return out;
  } },
  { id: "total-rows", ref: "4.1", rule: "Total row: 02 split €2,600.00, 02 custom €2,500.00", run: bundle => {
    const out = result();
    for (const [id, want] of [["02-acceptance-letter-split", "€2,600.00"], ["02-acceptance-letter-custom", "€2,500.00"]]) {
      const email = byId(bundle.emails, id);
      if (!email) out.fail.push({ id, detail: "not in bundle" });
      else if (!hasBody(email)) out.skip.push({ id, reason: "no email body in bundle" });
      else if (rowValue(email, "Total") !== want) out.fail.push({ id, detail: `Total row: ${rowValue(email, "Total") ?? "missing"}, want ${want}` });
    }
    return out;
  } },
  { id: "split-letter-pdf", ref: "4.1, 9", rule: "Acceptance Letter PDF on split letter emails shows €2,600.00", run: async bundle => pdfCheck(bundle, ["02-acceptance-letter-split", "27-updated-letter", "27-updated-letter-payer", "27-updated-letter-parent"],
    text => (/2,600\.00/.test(text) ? null : "PDF has no 2,600.00")) },
  { id: "upgrade-email", ref: "4.2, 6.2, 9", rule: "x-package-upgraded: Two Window, €2,500.00, letter replaced (not \"stays as it was\")", run: bundle => {
    const out = result(), email = byId(bundle.emails, "x-package-upgraded");
    if (!email) out.fail.push({ id: "x-package-upgraded", detail: "not in bundle" });
    else if (!hasBody(email)) out.skip.push({ id: email.id, reason: "no email body in bundle" });
    else {
      const text = copyOf(email), missing = ["Two Window", "€2,500.00", "Acceptance Letter is attached"].filter(word => !text.includes(word));
      if (/stays as it was/i.test(text) || missing.length) out.fail.push({ id: email.id, detail: [/stays as it was/i.test(text) ? "says the letter stays as it was" : "", missing.length ? `missing ${missing.join(", ")}` : ""].filter(Boolean).join("; ") });
    }
    return out;
  } },
  { id: "upgrade-pdf", ref: "4.2, 9", rule: "x-package-upgraded attaches a letter PDF showing Two Window and €2,500.00 (not One Window)", run: async bundle => pdfCheck(bundle, ["x-package-upgraded"],
    text => [!/Two Window/i.test(text) && "no Two Window", !/2,500\.00/.test(text) && "no 2,500.00", /One Window/i.test(text) && "still says One Window"].filter(Boolean).join(", ") || null) },
  { id: "tolerance", ref: "4.3, 9", rule: "28 samples are over tolerance (1%, max €15); 28 player has the OUR line; any written-off note says €14.00", run: bundle => {
    const out = result();
    const samples = matching(bundle.emails, id => id.startsWith("28-"));
    if (!samples.length) out.fail.push({ id: "28-*", detail: "no small balance email in bundle" });
    for (const email of samples) {
      if (!hasBody(email)) { out.skip.push({ id: email.id, reason: "no email body in bundle" }); continue; }
      const due = euros(rowValue(email, "Due")), received = euros(rowValue(email, "Received"));
      if (Number.isNaN(due) || Number.isNaN(received)) { out.fail.push({ id: email.id, detail: "no Due and Received rows" }); continue; }
      const tolerance = Math.min(due * 0.01, 15);
      if (due - received <= tolerance + 1e-9) out.fail.push({ id: email.id, detail: `shortfall €${(due - received).toFixed(2)} is within tolerance €${tolerance.toFixed(2)}: 28 must not be sent` });
      else if (!/choose the option where you pay the transfer fees \(often called OUR\)/.test(oneLine(copyOf(email)))) out.fail.push({ id: email.id, detail: "no currency and OUR line" });
    }
    for (const email of audited(bundle.emails).filter(item => /^1[678]-/.test(item.id) && hasBody(item))) {
      const note = firstHit(copyOf(email), /[^.\n]*written off[^.\n]*/i);
      if (note && !note.includes("€14.00")) out.fail.push({ id: email.id, detail: `written-off note: ${note}` });
    }
    return out;
  } },
  { id: "card", ref: "4.5, 5.4, 9", rule: "13 card link issued shows €2,500.00 (no €2,625.00, no 5%); 13 card link request not sent", run: bundle => {
    const out = result(), email = byId(bundle.emails, "13-card-link-issued"), request = byId(bundle.emails, "13-card-link-request");
    if (!email) out.fail.push({ id: "13-card-link-issued", detail: "not in bundle" });
    else if (!hasBody(email)) out.skip.push({ id: email.id, reason: "no email body in bundle" });
    else {
      const text = copyOf(email), bad = firstHit(text, /€2,625\.00|\b5 ?%|card fee|surcharge/i);
      if (bad || !text.includes("€2,500.00")) out.fail.push({ id: email.id, detail: bad ?? "no €2,500.00" });
    }
    if (request && !request.off) out.fail.push({ id: request.id, detail: "present and not marked off (retired)" });
    return out;
  } },
  { id: "split-outreach", ref: "4.7, 9", rule: "Split variants of 20 and 22 (and x-onboard-reminder) carry the \"fully paid\" line", run: bundle => {
    const out = result();
    for (const [prefix, line] of Object.entries(SPLIT_LINES)) {
      const variants = audited(bundle.emails).filter(email => email.id.startsWith(prefix) && /split|not-paid|unpaid/.test(email.id));
      if (!variants.length) { out.fail.push({ id: `${prefix}*split*`, detail: "no split variant in bundle" }); continue; }
      for (const email of variants) {
        if (!hasBody(email)) out.skip.push({ id: email.id, reason: "no email body in bundle" });
        else if (!oneLine(copyOf(email)).includes(line)) out.fail.push({ id: email.id, detail: `missing "${line}"` });
      }
    }
    return out;
  } },
  { id: "checkin-final", ref: "4.6, 6.8", rule: "x-checkin-final has no guarantee line by default", run: bundle => {
    const out = result(), email = byId(bundle.emails, "x-checkin-final");
    if (!email) out.fail.push({ id: "x-checkin-final", detail: "not in bundle" });
    else if (!hasBody(email)) out.skip.push({ id: email.id, reason: "no email body in bundle" });
    else { const hit = firstHit(copyOf(email), /guarantee|program status/i); if (hit) out.fail.push({ id: email.id, detail: hit }); }
    return out;
  } },
  { id: "welcome-pack", ref: "6.3", rule: "Welcome Pack attached to 16, 17 and x-parent-set-password only; x-welcome-pack(-parent) not sent", run: bundle => {
    const out = result();
    for (const id of ["x-welcome-pack", "x-welcome-pack-parent"]) { const email = byId(bundle.emails, id); if (email && !email.off) out.fail.push({ id, detail: "present and not marked off" }); }
    const owners = { "16-": "16-youre-in", "17-": "17-youre-in-parent", "x-parent-set-password": "x-parent-set-password" };
    for (const [prefix, label] of Object.entries(owners)) {
      const emails = audited(bundle.emails).filter(email => email.id.startsWith(prefix));
      if (!emails.length) { out.fail.push({ id: label, detail: "not in bundle" }); continue; }
      for (const email of emails) {
        if (!email.attachmentsKnown) out.skip.push({ id: email.id, reason: "attachments unknown (no manifest)" });
        else if (!email.attachments.some(file => /welcome/i.test(file.name))) out.fail.push({ id: email.id, detail: "no Welcome Pack attachment" });
      }
    }
    for (const email of audited(bundle.emails).filter(item => item.attachmentsKnown && !Object.keys(owners).some(prefix => item.id.startsWith(prefix)))) {
      if (email.attachments.some(file => /welcome/i.test(file.name))) out.fail.push({ id: email.id, detail: "has a Welcome Pack attachment" });
    }
    return out;
  } },
];

async function pdfCheck(bundle, ids, test) {
  const out = result();
  for (const id of ids) {
    const email = byId(bundle.emails, id);
    if (!email) { out.fail.push({ id, detail: "not in bundle" }); continue; }
    if (!email.attachmentsKnown) { out.skip.push({ id, reason: "attachments unknown (no manifest)" }); continue; }
    const pdfs = email.attachments.filter(file => /\.pdf$/i.test(file.name ?? file.path ?? "") && !/welcome|invoice/i.test(file.name ?? ""));
    if (!pdfs.length) { out.fail.push({ id, detail: "no letter PDF attached" }); continue; }
    for (const file of pdfs) {
      const text = await pdfString(file.path);
      if (text == null) out.skip.push({ id, reason: `cannot read ${file.name} (file missing, or no pdftotext and no pdfjs-dist)` });
      else { const problem = test(text); if (problem) out.fail.push({ id, detail: `${file.name}: ${problem}` }); }
    }
  }
  return out;
}

// ---------- report ----------

function verdictOf(outcome) { return outcome.fail.length ? "FAIL" : outcome.skip.length ? "SKIP" : outcome.na ? "NA" : "PASS"; }
function detailOf(outcome) {
  const clip = value => (value.length > 150 ? `${value.slice(0, 147)}...` : value);
  const items = outcome.fail.length ? outcome.fail.map(item => `${item.id}: ${clip(item.detail)}`) : outcome.skip.map(item => `${item.id}: ${item.reason}`);
  const list = outcome.fail.length ? outcome.fail : outcome.skip;
  if (!items.length) return outcome.na ?? "";
  return `${list.length} email${list.length === 1 ? "" : "s"}. ${items.slice(0, 3).join("; ").replace(/\|/g, "/")}${items.length > 3 ? `; +${items.length - 3} more` : ""}`;
}

async function main() {
  const args = process.argv.slice(2);
  const jsonAt = args.indexOf("--json"), jsonPath = jsonAt >= 0 ? args[jsonAt + 1] : join(tmpdir(), "fxp-r3-bundle-report.json");
  const source = args.find((arg, index) => !arg.startsWith("--") && (jsonAt < 0 || index !== jsonAt + 1));
  if (!source) { console.error("Usage: node check-bundle.mjs <bundle dir | https URL> [--json <file>]"); process.exit(3); }
  if (/portal-production|portal-db-production/i.test(source)) { console.error("Refusing a production source."); process.exit(3); }
  const dir = isUrl(source) ? await fetchBundle(source) : resolve(source);
  if (!existsSync(dir)) { console.error(`No such folder: ${dir}`); process.exit(3); }
  const bundle = loadBundle(dir);
  if (bundle.mode === "empty") { console.error(`No manifest.json, no *.html emails and no gallery cards in ${source}.`); process.exit(3); }
  const rows = [];
  for (const check of CHECKS) { const outcome = await check.run(bundle); rows.push({ id: check.id, ref: check.ref, rule: check.rule, result: verdictOf(outcome), detail: detailOf(outcome), failures: outcome.fail, skips: outcome.skip }); }
  const verdict = rows.some(row => row.result === "FAIL") ? "FAIL" : rows.some(row => row.result === "SKIP") ? "INCOMPLETE" : "PASS";
  const audience = audited(bundle.emails);
  console.log(`R3.1 bundle check: ${source}`);
  console.log(`Mode: ${bundle.mode}. Emails: ${bundle.emails.length} (${audience.length} player, parent or payer audited; ${bundle.emails.length - audience.length} staff, partner or off skipped).${bundle.excluded.length ? ` Excluded: ${bundle.excluded.join(", ")}.` : ""}`);
  if (bundle.mode === "gallery") console.log("Image-only gallery: subjects are checked, bodies cannot be read, so body checks are SKIP (never PASS).");
  if (bundle.mode === "files") console.log("No manifest.json: attachments are unknown, so PDF and attachment checks are SKIP (never PASS).");
  console.log("\n| Check | Spec | Result | Detail |\n|---|---|---|---|");
  for (const row of rows) console.log(`| ${row.rule} | ${row.ref} | ${row.result} | ${row.detail} |`);
  const counts = Object.fromEntries(["PASS", "FAIL", "SKIP", "NA"].map(key => [key, rows.filter(row => row.result === key).length]));
  console.log(`\nVerdict: ${verdict} (${counts.PASS} pass, ${counts.FAIL} fail, ${counts.SKIP} skip${counts.NA ? `, ${counts.NA} n/a` : ""})`);
  writeFileSync(jsonPath, JSON.stringify({ source, mode: bundle.mode, checkedAt: new Date().toISOString(), verdict, counts, checks: rows,
    emails: bundle.emails.map(email => ({ id: email.id, to: email.to, off: email.off, body: hasBody(email), attachments: email.attachments.map(file => file.name) })) }, null, 2));
  console.log(`JSON: ${jsonPath}`);
  process.exit(verdict === "PASS" ? 0 : verdict === "FAIL" ? 1 : 2);
}

await main();
