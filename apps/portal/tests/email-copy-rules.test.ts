import assert from "node:assert/strict";
import test from "node:test";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { FOOTER_LEGAL_LINE_DEFAULT } from "../src/lib/r3-settings";

/*
 * Issue #600 (R3 spec 3.1 to 3.3): the global rules every player, parent, payer and partner email follows. One test per rule over the preview list (`MAIL_SAMPLES`, the list `mail:preview`
 * writes), so a new email or a later copy change that breaks a rule fails here. Staff emails (`to: "staff"`) are outside the rules, and so is a sample marked `off: true` (an email
 * that is switched off).
 *
 * A rule an email cannot meet yet is listed in ALLOWED with the sample, the rule and the reason. Each entry says which issue removes it. When #601 and #602 land the list is empty,
 * and `an allowed entry still breaks its rule` fails for any entry that no longer needs its place.
 */

type Rule = "footer" | "headline" | "button" | "date" | "time" | "word" | "zone" | "timewords" | "dash";
const R601_56 = "rewritten by #601 (spec 5.6)", R601_57 = "rewritten by #601 (spec 5.7)", R602_63 = "rewritten by #602 (spec 6.3: the email stops sending)";
const R602_64 = "rewritten by #602 (spec 6.4)", R602_65 = "rewritten by #602 (spec 6.5)", R602_69 = "rewritten by #602 (spec 6.9)", R602_610 = "rewritten by #602 (spec 6.10)";
const ALLOWED: readonly { sample: string; rule: Rule; reason: string }[] = [
  { sample: "19-cv-ready.html", rule: "word", reason: R601_56 },
  { sample: "20-cv-approved.html", rule: "word", reason: R601_56 },
  { sample: "21-footage-received.html", rule: "word", reason: R601_56 },
  { sample: "21-footage-received-no-length.html", rule: "word", reason: R601_56 },
  { sample: "25-offer-ended.html", rule: "word", reason: R601_57 },
  { sample: "25-offer-ended.html", rule: "timewords", reason: R601_57 },
  { sample: "25-offer-ended-no-reopen.html", rule: "word", reason: R601_57 },
  { sample: "25-offer-ended-payer.html", rule: "timewords", reason: R601_57 },
  { sample: "x-welcome-pack.html", rule: "headline", reason: R602_63 },
  { sample: "x-welcome-pack-parent.html", rule: "headline", reason: R602_63 },
  { sample: "x-cv-failed.html", rule: "headline", reason: R602_64 },
  { sample: "x-cv-failed.html", rule: "button", reason: R602_64 },
  { sample: "x-onboard-reminder.html", rule: "headline", reason: R602_65 },
  { sample: "x-opportunity-alert.html", rule: "headline", reason: R602_69 },
  { sample: "x-opportunity-club-responded.html", rule: "headline", reason: R602_69 },
  { sample: "x-opportunity-reminder.html", rule: "headline", reason: R602_69 },
  { sample: "x-opportunity-reminder.html", rule: "word", reason: R602_69 },
  { sample: "x-unread-message.html", rule: "headline", reason: R602_610 },
  { sample: "x-unread-message.html", rule: "word", reason: R602_610 },
];

const decode = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&middot;/g, "·").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** The words a reader sees: comments (the Outlook copy of a button) and tags gone, entities decoded, links dropped (a link is not copy), spaces collapsed. */
const visible = (html: string) => decode(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<head>[\s\S]*?<\/head>/, "")).replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
/** A reference code is data, not copy: FXP-2EBA8E, FXP-ACC-0001, FXP-invoice-INV-000123. */
const withoutReferences = (value: string) => value.replace(/\bFXP-[A-Za-z0-9-]+/g, " ");
const headlineOf = (html: string) => decode(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").trim();
const buttonsOf = (html: string) => [...html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<a [^>]*text-transform:uppercase[^>]*>([^<]*)<\/a>/g)].map(match => decode(match[1]!).trim());
const linksOf = (html: string) => [...html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(match => decode(match[1]!).trim());

const ZONE = /\b(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z_]+(?:\/[A-Za-z_]+)?/;
const MONTH = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/g;

type Finding = { rule: Rule; detail: string };
/** Every rule one email breaks, from its subject, HTML and text. Empty when it follows them all. */
function findings(sample: (typeof MAIL_SAMPLES)[number]): Finding[] {
  const { html, text, subject } = sample.mail, found: Finding[] = [];
  const add = (rule: Rule, detail: string) => found.push({ rule, detail });
  const shown = withoutReferences(visible(html)), written = withoutReferences(text.replace(/https?:\/\/\S+/g, " ")), all = `${subject}\n${shown}\n${written}`;

  // 3.2: the three footer lines, the legal lines from the one value, Privacy Policy linked.
  const lines = text.trimEnd().split("\n"), tail = lines.slice(-3);
  if (tail[0] !== "Questions about the portal? onboarding@futxperform.com") add("footer", `support line: ${tail[0]}`);
  if (`${tail[1]}\n${tail[2]?.replace(/ · Privacy Policy: \S+$/, "")}` !== FOOTER_LEGAL_LINE_DEFAULT) add("footer", `legal lines: ${tail.slice(1).join(" / ")}`);
  if (!/ · Privacy Policy: https:\/\/\S+$/.test(tail[2] ?? "") || !/<a [^>]*href="https:\/\/[^"]*"[^>]*>Privacy Policy<\/a>/.test(html)) add("footer", "Privacy Policy link");
  if (!html.includes(FOOTER_LEGAL_LINE_DEFAULT.split("\n").join("<br>"))) add("footer", "legal lines in the HTML");

  // 3.1: the headline ends with a full stop; buttons say your, never my; no FXP, admin, closer or locked; no dash as punctuation.
  const headline = headlineOf(html);
  // The activation code email's headline is the 6-digit code itself, which the player copies: data, not a sentence.
  if (!headline.endsWith(".") && !/^\d{6}$/.test(headline)) add("headline", headline);
  for (const label of [...buttonsOf(html), ...linksOf(html)]) if (/\bmy\b/i.test(label)) add("button", label);
  for (const match of all.matchAll(/\bFXP\b|\badmins?\b|\badministrators?\b|\bclosers?\b|\block(?:s|ed|ing)?\b/gi)) add("word", match[0]);
  for (const match of all.matchAll(/[‒-―−]|\s-{1,2}\s/g)) add("dash", JSON.stringify(match[0]));

  // 3.1: every date is DD/MM/YYYY, every time 24 hour.
  for (const match of all.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) add("date", match[0]);
  for (const match of all.matchAll(MONTH)) add("date", match[0]);
  for (const match of all.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g)) if (match[3]!.length !== 4 || Number(match[1]) > 31 || Number(match[2]) > 12 || match[1]!.length !== 2 || match[2]!.length !== 2) add("date", match[0]);
  for (const match of all.matchAll(/\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi)) add("time", match[0]);

  // 3.3: never a raw zone (rule zone); a player's time says "your time", a parent's or payer's says "{first name}'s time ({city})".
  for (const match of all.matchAll(new RegExp(ZONE, "g"))) add("zone", match[0]);
  for (const match of written.matchAll(/\b(?:[01]\d|2[0-3]):[0-5]\d\b(?!:)([^\n]{0,60})/g)) {
    const after = match[1] ?? "";
    const ok = sample.to === "parent" || sample.to === "payer" ? /^ (?:[^\s,.]+|the player)'s time \([^()]+\)/.test(after) : /^ your time\b/.test(after);
    if (!ok) add("timewords", `${match[0]}${after}`);
  }
  return found;
}

const rated = MAIL_SAMPLES.filter(sample => sample.to !== "staff" && !(sample as { off?: boolean }).off);
const allowed = (sample: string, rule: Rule) => ALLOWED.some(entry => entry.sample === sample && entry.rule === rule);

test("the rules cover every player, parent, payer and partner email in the preview list", () => {
  assert.ok(rated.length >= 55, `${rated.length} samples`);
  for (const entry of ALLOWED) {
    assert.ok(MAIL_SAMPLES.some(sample => sample.file === entry.sample), `${entry.sample} is a sample`);
    assert.ok(entry.reason.trim().length > 10, `${entry.sample}: say why`);
  }
});

for (const sample of rated) {
  test(`${sample.file}: follows spec 3.1 to 3.3`, () => {
    const broken = findings(sample).filter(finding => !allowed(sample.file, finding.rule));
    assert.deepEqual(broken, [], `${sample.file} breaks: ${broken.map(finding => `${finding.rule} (${finding.detail})`).join("; ")}`);
  });
}

test("an allowed entry still breaks its rule (the list shrinks as emails are rewritten)", () => {
  for (const entry of ALLOWED) {
    const sample = rated.find(item => item.file === entry.sample);
    assert.ok(sample, `${entry.sample} is rated`);
    assert.ok(findings(sample).some(finding => finding.rule === entry.rule), `${entry.sample} no longer breaks ${entry.rule}: remove its entry`);
  }
});

test("the checks catch a violation of each rule", () => {
  const base = MAIL_SAMPLES.find(sample => sample.file === "x-launch-active.html")!;
  const broken = (change: (mail: typeof base.mail) => typeof base.mail) => findings({ ...base, mail: change(base.mail) }).map(finding => finding.rule);
  assert.deepEqual(broken(mail => mail), []);
  assert.ok(broken(mail => ({ ...mail, text: mail.text.replace("Questions about the portal?", "Questions?") })).includes("footer"));
  assert.ok(broken(mail => ({ ...mail, html: mail.html.replace(/\.<\/h1>/, "</h1>") })).includes("headline"));
  assert.ok(broken(mail => ({ ...mail, html: mail.html.replace(">Sign in<", ">Sign in to my portal<") })).includes("button"));
  assert.ok(broken(mail => ({ ...mail, text: `${mail.text}\nAsk your closer.` })).includes("word"));
  assert.ok(broken(mail => ({ ...mail, text: `${mail.text}\nDue 2026-12-02.` })).includes("date"));
  assert.ok(broken(mail => ({ ...mail, text: `${mail.text}\nUntil 11:59 pm.` })).includes("time"));
  assert.ok(broken(mail => ({ ...mail, text: `${mail.text}\nUntil 23:59 Europe/Lisbon.` })).includes("zone"));
  assert.ok(broken(mail => ({ ...mail, text: `${mail.text}\nOne step — then done.` })).includes("dash"));
});
