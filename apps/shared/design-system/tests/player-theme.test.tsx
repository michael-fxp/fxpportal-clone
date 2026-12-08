// Issue #300: the premium black-and-gold player theme. The new CSS is all under the player scope (admin, closer and sign-in screens unchanged), every animation has a
// reduced-motion rule, and the shared pieces render the markup the screens (PR 2 and PR 3) build on. Colours and contrast: player-contrast.test.tsx.
// ds-allow-hardcode:start. A test file: the literal values are the expected CSS and markup it asserts.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BlurredPreview, Button, Card, DeadlineCountdown, Icon, LockedTile, LockedTiles, PreviewFrame, ProgressBar, SampleBlock, ProgressRing, PublicLayout, StatusBadge, StatusDot, StepBar, flipGroups } from "../src/components";

const styles = (name: string) => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), "utf8");
const theme = styles("player-theme");
const bare = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

/** Top-level blocks of a stylesheet: [prelude, body]; at-rules keep their body for a second pass. */
function blocks(source: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0, start = 0, open = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "{") { if (depth === 0) open = i; depth++; }
    else if (source[i] === "}") { depth--; if (depth === 0) { out.push([source.slice(start, open).trim(), source.slice(open + 1, i)]); start = i + 1; } }
  }
  return out;
}
/** Selectors split on the commas that are not inside parentheses. */
function selectors(prelude: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < prelude.length; i++) {
    if (prelude[i] === "(") depth++;
    else if (prelude[i] === ")") depth--;
    else if (prelude[i] === "," && depth === 0) { out.push(prelude.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, prelude.slice(from).trim()];
}
/** Every style rule, at-rule bodies included (keyframes left out), as [selector list, declarations, the at-rule it sits in]. */
function rules(source: string, within = ""): [string, string, string][] {
  return blocks(bare(source)).flatMap(([prelude, body]) => prelude.startsWith("@keyframes") ? [] : prelude.startsWith("@") ? rules(body, prelude) : [[prelude, body, within] as [string, string, string]]);
}
// Issue #310: the player sign-in screens add `:root .auth-screen.ds-player-theme[data-theme]`, (0,4,0) so it beats the saved-light and the dark auth rules (the auth block test below).
// Screens 07 to 12: the live frame's block adds `.ds-player-shell.ds-player-shell--live[data-theme]` and `.ds-player-shell[data-theme]` (the completion moment).
const SCOPES = [":is(.ds-player-shell,.ds-player-menu,.ds-player-theme)", ":is(.ds-player-shell,.ds-player-theme)", ".ds-player-shell ", ".ds-player-shell.ds-player-shell--live[data-theme] ", ".ds-player-shell.ds-player-shell--lean[data-theme] ", ".ds-player-shell[data-theme] ", ".public-screen.ds-player-theme", ":root .auth-screen.ds-player-theme[data-theme]"];

test("admin and closer guard: every rule in player-theme.css sits under the player scope", () => {
  const all = rules(theme);
  assert.ok(all.length > 60, "the rules were read");
  for (const [prelude] of all) for (const selector of selectors(prelude)) assert.ok(SCOPES.some(scope => selector.startsWith(scope)), `unscoped selector: ${selector}`);
  assert.match(styles("index"), /@import "\.\/player-theme\.css";\s*$/, "loaded last, after the shared button, status, countdown and glass styles");
});

test("admin and closer guard: the shared .btn-primary, .fxp-status--*, .ds-deadline-countdown, .ds-glass, auth and public styles are byte for byte as before #300", () => {
  const before: Record<string, string> = {
    button: "a5839bf9380b75d6965e9a1848fd19809eb484bea745d93063e9a4a333c99706",
    review: "433e654dd81987038ff3a95d284a7fd256fb2994412c75ae3e6e6357bb994915",
    "deadline-countdown": "e2fe45f81af8326ad81261c0bc31432189dabd80a46e87dbfff29ee9b806a5f6",
    glass: "13745a42b2d0400061eb8090b5b61630bf8ea2ff1420c15635c225f0fb3d256d",
    auth: "c255f48f4c2cebc7f90690886c52e96556f44ef3af3bc9910969511bb5e63007",
    public: "faac886789566712ccac3a7efe0bbb7597b49f801468e02237d909ec529b4009",
  };
  for (const [name, hash] of Object.entries(before)) assert.equal(createHash("sha256").update(styles(name)).digest("hex"), hash, `${name}.css changed: keep new rules in the player scope (player-theme.css)`);
  // The player-scope rules for these pieces are only in player-theme.css and player-shell.css, and the latter's token block names only the player scopes.
  const shell = styles("player-shell");
  assert.match(shell, /^\.ds-player-shell,\.ds-player-menu,\.ds-player-theme\{--ink-0:/m);
  for (const name of ["button", "review", "deadline-countdown", "glass", "auth", "public", "theme"]) assert.ok(!/ds-player-theme|--brush|ds-icon-motion|ds-flip/.test(styles(name)), `${name}.css has no player-theme rule`);
});

test("every new animation stops under prefers-reduced-motion; the sheen is hidden", () => {
  const animated = rules(theme).filter(([, body, within]) => !within.includes("prefers-reduced-motion") && /(^|;)\s*animation(-name)?:(?!\s*none)/.test(body));
  assert.ok(animated.length >= 5, "the sheen, the icon moves, the flip and the two dots");
  const reduced = rules(theme).filter(([, body, within]) => within.includes("prefers-reduced-motion:reduce") && /animation:none/.test(body)).flatMap(([prelude]) => selectors(prelude));
  for (const [prelude] of animated) for (const selector of selectors(prelude)) {
    const base = selector.replace(/--(zap|pop|fly|twinkle|nudge|spin|drop)$/, "");
    assert.ok(reduced.includes(selector) || reduced.includes(base), `no reduced-motion rule for ${selector}`);
  }
  const keyframes = [...bare(theme).matchAll(/@keyframes ([\w-]+)/g)].map(match => match[1]!);
  assert.deepEqual(keyframes.sort(), ["ds-brush-sheen", "ds-flip-in", "ds-icon-drop", "ds-icon-fly", "ds-icon-nudge", "ds-icon-pop", "ds-icon-spin", "ds-icon-twinkle", "ds-icon-zap", "ds-pulse-positive", "ds-pulse-urgent"]);
  assert.match(bare(theme), /@media \(prefers-reduced-motion:reduce\)\{[^@]*\.btn-primary:not\(:disabled,\[aria-disabled=true\]\)::after\{animation:none;display:none\}/);
});

test("the primary button in the player scope: brushed gold, uppercase, 48px, a #E3C88F focus outline, the warm-grey disabled state; staff keep the 8px shape", () => {
  const css = bare(theme);
  assert.match(css, /\.btn\.btn-primary\{text-transform:uppercase;letter-spacing:\.06em;font-weight:800\}/);
  assert.match(css, /\[data-theme\] \.btn\.btn-primary:is\(button,a\):not\(\.btn-icon\)\{min-height:48px\}/, "48px (specificity: the QA #305 test)");
  assert.match(css, /\.btn-primary:not\(:disabled,\[aria-disabled=true\]\)\{[^}]*color:var\(--brush-ink\);[^}]*var\(--brush\) padding-box,var\(--brush-rim\) border-box/);
  assert.match(css, /animation:ds-brush-sheen 3\.2s/);
  assert.match(css, /\.btn-primary:focus-visible\{outline:2px solid var\(--gold-text\);outline-offset:3px\}/);
  assert.match(css, /\.btn-primary:not\(:disabled,\[aria-disabled=true\]\):is\(:active,\.is-pressed\)\{transform:translateY\(1px\)/, "pressed per the mockup");
  assert.match(styles("button"), /\.btn\{[^}]*border-radius:8px/, "the shared staff shape");
});

test("Button motion: the icon gets the move class (one of zap, pop, fly, twinkle, nudge, spin, drop), stays aria-hidden, and nothing without an icon", () => {
  const html = renderToStaticMarkup(h(Button, { icon: "bolt", motion: "zap" }, "Secure my spot"));
  assert.match(html, /^<button class="btn btn-primary"><svg [^>]*class="ds-icon-motion ds-icon-motion--zap"[^>]*aria-hidden="true"|^<button class="btn btn-primary"><svg [^>]*aria-hidden="true"[^>]*class="ds-icon-motion ds-icon-motion--zap"/);
  assert.equal(renderToStaticMarkup(h(Button, { motion: "spin" }, "Retry")), '<button class="btn btn-primary">Retry</button>');
  assert.equal(renderToStaticMarkup(h(Button, { icon: "check" }, "Go")).includes("ds-icon-motion"), false, "no motion unless asked");
  for (const move of ["zap", "pop", "fly", "twinkle", "nudge", "spin", "drop"]) assert.match(bare(theme), new RegExp(`\\.ds-icon-motion--${move}\\{animation-name:ds-icon-${move}\\}`));
});

test("the icon map has the redesign's glyphs", () => {
  for (const name of ["crown", "sparkle", "door-open", "arrow-circle-right", "lock-simple", "bolt", "check-circle", "paper-plane", "refresh", "download"] as const) {
    assert.match(renderToStaticMarkup(h(Icon, { name })), /^<svg [^>]*aria-hidden="true"/, name);
  }
});

test("glass cards and the highlighted card in the player scope; the shared auth glass recipe is untouched", () => {
  const css = bare(theme);
  assert.match(css, /:is\(\.ds-glass,\.ds-glass-backdrop\)\{--glass-tint:inherit;/, "the shared glass takes the player tokens inside the scope");
  assert.match(css, /\.ds-glass--highlight\{[^}]*radial-gradient\(120% 80% at 50% -20%,rgb\(198 160 90 \/ \.16\)[^}]*inset 0 0 0 1px rgb\(214 182 118 \/ \.32\)/);
  assert.ok(!/ds-glass--highlight[^{]*\{[^}]*border-left/.test(css), "no left bar");
  assert.match(css, /@supports not \(\(backdrop-filter:blur\(1px\)\) or \(-webkit-backdrop-filter:blur\(1px\)\)\)\{[^{]*\{background:var\(--glass-solid\)\}\}/);
  assert.match(css, /@media \(prefers-reduced-transparency:reduce\)\{[^{]*\{background:var\(--glass-solid\);-webkit-backdrop-filter:none;backdrop-filter:none\}\}/);
  assert.equal(renderToStaticMarkup(h(Card, { highlight: true }, "x")), '<section class="form-card ds-glass--highlight">x</section>');
  assert.equal(renderToStaticMarkup(h(Card, null, "x")), '<section class="form-card">x</section>', "no change without the prop");
});

test("selections are outlined on a gold wash, the chosen one with a 2px edge and semibold; never a solid fill", () => {
  const css = bare(theme);
  assert.match(css, /\.tabs:not\(\.tabs--underline\) \.tab\[aria-selected=true\]\{background:var\(--gold-surface\);color:var\(--gold-text\);font-weight:600;box-shadow:inset 0 0 0 2px var\(--accent\)\}/);
  assert.match(css, /\.choice-item:has\(>\.choice-option\[data-state=checked\]\)\{background:var\(--gold-surface\);border-color:var\(--accent\);box-shadow:inset 0 0 0 1px var\(--accent\)/);
  assert.match(css, /\.ds-pill-tabs__tab\[aria-selected=true\]\{background:var\(--gold-surface\)/);
  for (const [prelude, body] of rules(theme)) if (/aria-selected=true|data-state=checked/.test(prelude)) assert.ok(!/background:var\(--(accent|fxp-gold|action)\)/.test(body), `${prelude} is not a solid fill`);
});

test("the tab island is warm glass; the current tab is gold highlight on a gold-tinted pill", () => {
  const css = bare(theme);
  assert.match(css, /\.ds-player-shell \.ds-player-tabs\{background:[^}]*var\(--grain\)[^}]*backdrop-filter:blur\(18px\) saturate\(160%\);\s*box-shadow:inset 0 0 0 1px var\(--control-line\)/);
  assert.match(css, /\.ds-player-shell \.ds-player-tabs__tab\[aria-current=page\]\{color:var\(--gold-text\);/);
});

test("the flip countdown: large tiles with units and inline tiles in a row, gold or urgent red with a dot; the polite text and the server render stay", () => {
  const now = Date.UTC(2026, 10, 26, 10, 0, 0), deadline = now + ((2 * 24 + 4) * 3600 + 13 * 60 + 22) * 1000;
  assert.deepEqual(flipGroups(deadline, now).map(group => `${group.digits} ${group.unit}`), ["02 days", "04 hours", "13 min", "22 sec"]);
  assert.deepEqual(flipGroups(now + 61_000, now).map(group => group.unit), ["hours", "min", "sec"], "no days part under a day");
  const large = renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: deadline, initialNowMs: now, label: "Spot held until", variant: "flip" }));
  assert.match(large, /^<div class="ds-deadline-countdown ds-deadline-countdown--flip ds-deadline-countdown--large"><span class="ds-deadline-countdown-label">Spot held until<\/span><span class="ds-flip" aria-hidden="true">/);
  assert.match(large, /<span class="ds-flip__group"><span class="ds-flip__pair"><span class="ds-flip__tile"><span class="ds-flip__digit">0<\/span><\/span><span class="ds-flip__tile"><span class="ds-flip__digit">2<\/span><\/span><\/span><span class="ds-flip__unit">days<\/span><\/span>/);
  assert.match(large, /<span class="sr-only" aria-live="polite">2 days, 4 hours and 13 minutes<\/span><\/div>$/);
  const inline = renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now + 3_600_000, initialNowMs: now, label: "Offer ends in", variant: "flip", size: "inline", tone: "urgent" }));
  assert.match(inline, /class="ds-deadline-countdown ds-deadline-countdown--flip ds-deadline-countdown--inline ds-deadline-countdown--urgent"><span class="ds-deadline-countdown-label"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>Offer ends in<\/span>/);
  assert.equal([...inline.matchAll(/ds-flip__colon/g)].length, 2);
  assert.ok(!inline.includes("ds-flip__unit"));
  assert.match(renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now - 1, initialNowMs: now, variant: "flip", expiredLabel: "Offer ended" })), /is-done.*<span class="ds-flip__done" aria-hidden="true">Offer ended<\/span><span class="sr-only" aria-live="polite">Offer ended<\/span>/);
  assert.match(renderToStaticMarkup(h(DeadlineCountdown, { deadlineMs: now + 3_600_000, initialNowMs: now })), /^<div class="ds-deadline-countdown"><svg/, "the pill stays the default");
  assert.match(bare(theme), /\.ds-flip__tile\{[^}]*color:var\(--flip-ink\)/);
  assert.match(bare(theme), /\.ds-deadline-countdown--flip\{[^}]*--flip-ink:var\(--gold-text\)/);
});

test("status dots and badges: red for urgency, green for positive, a dot when the badge has no icon", () => {
  assert.equal(renderToStaticMarkup(h(StatusDot, { tone: "urgent" })), '<span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"></span>');
  assert.equal(renderToStaticMarkup(h(StatusDot, { tone: "positive" })), '<span class="ds-status-dot ds-status-dot--positive" aria-hidden="true"></span>');
  const css = bare(theme);
  assert.match(css, /\.ds-status-dot--urgent\{background:var\(--urgent\);[^}]*animation:ds-pulse-urgent/);
  assert.match(css, /\.ds-status-dot--positive\{background:var\(--positive\);[^}]*animation:ds-pulse-positive/);
  assert.match(css, /\.fxp-status\.fxp-status--success\{--tone-bg:var\(--success-surface\);--tone-fg:var\(--positive\)/);
  assert.match(css, /\.fxp-status\.fxp-status--danger\{--tone-bg:var\(--error-surface\);--tone-fg:var\(--urgent\)/);
  assert.match(css, /\.fxp-status:is\(\.fxp-status--success,\.fxp-status--danger\):not\(:has\(>svg\)\)::before\{content:""/);
  assert.equal(renderToStaticMarkup(h(StatusBadge, { tone: "success" }, "Paid")), '<span class="fxp-status fxp-status--success">Paid</span>', "staff markup unchanged");
  assert.match(css, /\.field-error:not\(\[hidden\],:empty\)::before\{content:""/, "form errors: the urgency red with a dot before the text");
});

test("progress: a brushed ring (flat gold outside the scope), outlined gold done markers (issue #309), an outlined current marker, a brushed bar and a 2px step bar on a 3:1 warm-grey track", () => {
  const ring = renderToStaticMarkup(h(ProgressRing, { done: 1, total: 4 }));
  const id = /<linearGradient id="([^"]+)"/.exec(ring)?.[1];
  assert.ok(id, "the ring carries its brush");
  assert.ok(ring.includes(`--ring-brush:url(#${id})`), "the scope points the stroke at it");
  assert.match(bare(theme), /\.ds-ring__value\{stroke:var\(--ring-brush,var\(--fxp-gold\)\)\}/);
  assert.match(styles("player-shell"), /\.ds-ring__value\{stroke:var\(--fxp-gold,#c9a050\)/, "outside the scope the arc stays flat");
  // Issue #309: "Your journey" showed several solid-gold done markers; a done step is an outlined gold check, so the primary action stays the one solid gold.
  assert.match(bare(theme), /\.progress-step--complete \.progress-step__marker\{border-color:var\(--accent\);background:var\(--gold-wash\);color:var\(--gold-text\)\}/);
  assert.match(styles("player-shell"), /\.ds-player-shell \.progress-step--current \.progress-step__marker\{border-color:var\(--accent\);background:var\(--gold-surface\)/);
  assert.equal(renderToStaticMarkup(h(ProgressBar, { value: 3, max: 4, label: "Highlights uploaded" })), '<div class="ds-progress-bar" role="progressbar" aria-label="Highlights uploaded" aria-valuemin="0" aria-valuemax="4" aria-valuenow="3"><span class="ds-progress-bar__fill" style="width:75%"></span></div>');
  assert.match(renderToStaticMarkup(h(ProgressBar, { value: 9, max: 4, label: "x" })), /aria-valuenow="4".*width:100%/);
  assert.equal(renderToStaticMarkup(h(StepBar, { total: 3, current: 1 })), '<div class="ds-step-bar" role="img" aria-label="Step 2 of 3"><span class="ds-step-bar__step" data-state="done"></span><span class="ds-step-bar__step" data-state="current"></span><span class="ds-step-bar__step" data-state="todo"></span></div>');
  // Issue #309: the later segments were --ink-3, barely visible on the card; the track is the warm-grey control line (3:1 on the card, player-contrast.test.tsx).
  assert.match(bare(theme), /\.ds-step-bar__step\{flex:1;height:2px;border-radius:2px;background:var\(--control-line\)\}/);
  assert.match(bare(theme), /\.ds-step-bar__step\[data-state=current\]\{background:linear-gradient\(90deg,var\(--accent\) 50%,var\(--control-line\) 50%\)\}/);
});

test("one solid-gold rule: the next-step icon tile is outlined; locks are a thin, muted lock-simple", () => {
  assert.match(styles("player-shell"), /\.ds-next-card__icon\{[^}]*background:var\(--gold-surface,#272117\);color:var\(--gold-text,#e3c88f\);box-shadow:inset 0 0 0 1px var\(--accent,#c6a05a\)\}/);
  for (const [prelude, body] of [...rules(theme), ...rules(styles("player-shell"))]) {
    if (/btn-primary|ds-switch|skip|__dot|ds-file-slot__bar|ds-readiness__row\[data-state=done\]|ds-step-bar|ds-progress-bar|position-pitch|ds-completion__mark::before|ds-trading-card__position|ds-stage-timeline__item\[data-state=done\]|ds-guide__progress-bar/.test(prelude)) continue; // screen 06: the guide's 3px brushed watch bar is a progress marker, as the step bar; the completion mark: a 2px brushed ring, masked to its edge (PR 2); the Profile's brushed position tag (PR 3, the PRD's screen 11; issue #309 moved it to the trading card, the only card since #384); done progress markers are no longer skipped (issue #309: outlined); the Market timeline's 2px connector, gold up to the current stage (PR 3)
    assert.ok(!/(^|;)background(-color)?:var\(--(fxp-gold|accent|action|brush)\)/.test(body), `solid gold outside the main action: ${prelude}`);
  }
  const tile = renderToStaticMarkup(h(LockedTile, { icon: "film", title: "Highlights", line: "Your best moments", onOpen: () => undefined }));
  assert.match(tile, /<span class="ds-locked-tile__lock"><svg [^>]*>.*<\/svg><\/span>/);
  assert.equal(tile.match(/<span class="ds-locked-tile__lock">(<svg[\s\S]*?<\/svg>)/)![1], renderToStaticMarkup(h(Icon, { name: "lock-simple", size: 18, weight: "light" })));
  assert.ok(renderToStaticMarkup(h(BlurredPreview, { message: "Unlocks after payment" }, "x")).includes(renderToStaticMarkup(h(Icon, { name: "lock-simple", size: 18, weight: "light" }))));
});

test("PublicLayout playerTheme: dark only, no theme switch, the player palette on portaled layers; other public pages unchanged", () => {
  const themed = renderToStaticMarkup(h(PublicLayout, { brandLabel: "Player Agreement", playerTheme: true, themeToggle: true }, h("p", null, "Body")));
  assert.match(themed, /(^|\/>)<div class="public-screen ds-player-theme" data-theme="dark">/);
  assert.ok(!/theme-toggle|aria-label="[^"]*theme/i.test(themed), "no light/dark switch");
  const plain = renderToStaticMarkup(h(PublicLayout, { brandLabel: "Player card", themeToggle: false }, h("p", null, "Body")));
  assert.match(plain, /(^|\/>)<div class="public-screen"><div class="public-frame">/);
  assert.match(bare(theme), /\.public-screen\.ds-player-theme\{background:var\(--canvas\);color:var\(--ink\)\}/);
  // Issue #310: /privacy and /terms opt in too (they moved out of the default list on purpose). Issue #384: the public player card too.
  for (const path of ["../../../portal/src/app/card/[id]/page.tsx", "../../../portal/src/app/(payment)/player/agreement/page.tsx", "../../../portal/src/app/(auth)/pay/[token]/page.tsx", "../../../portal/src/app/(auth)/privacy/page.tsx", "../../../portal/src/app/(auth)/terms/page.tsx"]) {
    const page = readFileSync(new URL(path, import.meta.url), "utf8");
    const layouts = [...page.matchAll(/<PublicLayout [^>]*>/g)].map(match => match[0]);
    assert.ok(layouts.length > 0 && layouts.every(tag => / playerTheme>$/.test(tag)), `${path} opts in`);
  }
  // Issue #310: the shared sign-in screens (sign-in, reset, change and set password, the invitation) all go through PortalAuthLayout, which opts in.
  const portalAuth = readFileSync(new URL("../../../portal/src/components/portal-auth-layout.tsx", import.meta.url), "utf8");
  assert.match(portalAuth, /<AuthLayout [^>]* playerTheme\n/, "portal-auth-layout.tsx opts in");
  for (const path of ["../../../portal/src/app/cv/[slug]/page.tsx", "../../../portal/src/app/cv/[slug]/[id]/page.tsx", "../../../portal/src/app/not-found.tsx"]) {
    assert.ok(!readFileSync(new URL(path, import.meta.url), "utf8").includes("playerTheme"), `${path} keeps the default`);
  }
});
// ds-allow-hardcode:end

// QA fixes on PR #305 (issue #300).
// ds-allow-hardcode:start. Test literals.
/** [ids, classes/attributes/pseudo-classes, elements]; :is() and :not() take their most specific argument, :where() nothing. */
function specificity(selector: string): number[] {
  let rest = "", total = [0, 0, 0];
  const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]!);
  for (let i = 0; i < selector.length;) {
    const m = /^:(is|not|where)\(/.exec(selector.slice(i));
    if (!m) { rest += selector[i]; i++; continue; }
    let depth = 1, j = i + m[0].length;
    for (; depth > 0; j++) { if (selector[j] === "(") depth++; else if (selector[j] === ")") depth--; }
    const inside = selector.slice(i + m[0].length, j - 1);
    if (m[1] !== "where") total = add(total, selectors(inside).map(specificity).reduce((a, b) => (compare(a, b) >= 0 ? a : b)));
    rest += " "; i = j;
  }
  rest = rest.replace(/::[\w-]+/g, " ");
  const ids = (rest.match(/#[\w-]+/g) ?? []).length, classes = (rest.match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g) ?? []).length;
  const elements = (rest.replace(/\[[^\]]+\]/g, " ").match(/(^|[\s>+~(])[a-z][\w-]*/gi) ?? []).length;
  return add(total, [ids, classes, elements]);
}
const compare = (a: number[], b: number[]) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;

test("QA #305: a primary <button> and <a> in the player scope are 48px tall; the rule beats every 44px tap-target rule of the scope", () => {
  const primary = rules(theme).find(([prelude, body, within]) => !within && /min-height:48px/.test(body) && /\.btn\.btn-primary/.test(prelude));
  assert.ok(primary, "the 48px rule");
  const [prelude] = primary;
  for (const element of ["button", "a"]) assert.ok(new RegExp(`:is\\(button,a\\)`).test(prelude) || prelude.includes(element), `${element} is covered`);
  const mine = specificity(selectors(prelude)[0]!);
  assert.deepEqual(mine, [0, 5, 1]);
  const tapTargets = [...rules(styles("player-shell")), ...rules(theme)].filter(([sel, body, within]) => !within && /min-height:44px/.test(body) && /\bbutton\b|\ba\b|\.fxp-button/.test(sel));
  assert.ok(tapTargets.length >= 2, "the shell's and the portaled layers' 44px rules");
  for (const [sel] of tapTargets) for (const one of selectors(sel)) assert.ok(compare(mine, specificity(one)) > 0, `48px loses to ${one} ${specificity(one)}`);
  // The pinned main action on a phone keeps its 52px.
  const pinned = rules(theme).find(([sel, body, within]) => within.includes("max-width:640px") && /min-height:52px/.test(body) && /\.ds-primary-action/.test(sel));
  assert.ok(pinned && compare(specificity(selectors(pinned[0])[0]!), mine) > 0, "the pinned 52px beats the 48px");
  assert.deepEqual(specificity(".ds-player-shell[data-theme] :is(button,.fxp-button,a.fxp-button,[role=tab],select,input:not([type=checkbox]):not([type=radio]))"), [0, 4, 1], "the specificity helper agrees with the QA report");
});

test("QA #305: the on sound switch is outlined (no second solid gold on /settings); its thumb's side and 2px edge mark the state", () => {
  const shell = styles("player-shell");
  assert.match(shell, /\.ds-player-shell \.ds-switch\[aria-checked=true\]\{background:var\(--gold-surface\);box-shadow:inset 0 0 0 2px var\(--accent\)\}/);
  assert.match(styles("controls"), /\.ds-switch\[aria-checked=true\]>span\{transform:translateX\(20px\)\}/, "the thumb moves across");
});

test("QA #305: the score ring's caption wraps inside the ring; locked tiles go to two columns by their frame's width and titles wrap clear of the lock", () => {
  const readiness = styles("readiness");
  assert.match(readiness, /\.ds-ring__caption\{max-width:calc\(var\(--ring-size,64px\) \* \.66\);[^}]*text-align:center;[^}]*overflow-wrap:anywhere/);
  assert.match(renderToStaticMarkup(h(ProgressRing, { done: 60, total: 100, size: 120, caption: "Window ready" })), /<span class="ds-ring__caption">Window ready<\/span>/);
  const locked = styles("locked-preview");
  assert.match(locked, /\.ds-locked-tiles-frame\{container-type:inline-size\}/);
  assert.match(locked, /@container \(min-width:560px\)\{\.ds-locked-tiles\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
  assert.ok(!/@media\(min-width:640px\)\{\.ds-locked-tiles/.test(locked), "not by the screen's width");
  assert.match(locked, /\.ds-locked-tile__title\{[^}]*overflow-wrap:anywhere/);
  assert.match(locked, /\.ds-locked-tile__text\{[^}]*flex:1;[^}]*min-width:0\}/);
  assert.match(locked, /\.ds-locked-tile__lock\{flex:none;/);
  assert.match(renderToStaticMarkup(h(LockedTiles, { label: "Inside" }, [h("span", { key: 1 }, "a")])), /^<div class="ds-locked-tiles-frame"><ul class="ds-locked-tiles" aria-label="Inside"><li>/);
});
// ds-allow-hardcode:end

// ds-allow-hardcode:start. PR 2 (the paid journey screens): the props the screens use and their scoped styles.
test("PR 2: ButtonIcon and FormActions animate the icon of a link or a submit; the icon stays decorative", async () => {
  const { ButtonIcon, FormActions } = await import("../src/components");
  assert.equal(renderToStaticMarkup(h(ButtonIcon, { name: "bolt", motion: "zap" })), renderToStaticMarkup(h(Icon, { name: "bolt", size: 16, className: "ds-icon-motion ds-icon-motion--zap" })));
  assert.match(renderToStaticMarkup(h(ButtonIcon, { name: "bolt" })), /^<svg [^>]*aria-hidden="true"/);
  const actions = renderToStaticMarkup(h(FormActions, { submitLabel: "Send", submitIcon: "check-circle", submitMotion: "pop" }));
  assert.match(actions, /<button[^>]*type="submit"[^>]*><svg [^>]*class="ds-icon-motion ds-icon-motion--pop"[^>]*aria-hidden="true"[\s\S]*<\/svg>Send<\/button>/);
  assert.doesNotMatch(renderToStaticMarkup(h(FormActions, { submitLabel: "Send" })), /<svg/, "no icon unless asked");
});

test("PR 2: an urgent stat and the onboard-by chip carry a red dot; the status card can carry a green one; You're in celebrates", async () => {
  const { StatTile, StatusCard, ReadinessPanel, PaymentResult } = await import("../src/components");
  assert.match(renderToStaticMarkup(h(StatTile, { value: 39, label: "Days to the window", tone: "urgent" })), /data-tone="urgent"><span class="ds-stat-tile__value"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>39<\/span>/);
  assert.doesNotMatch(renderToStaticMarkup(h(StatTile, { value: 3, label: "x", tone: "muted" })), /ds-status-dot/);
  assert.match(renderToStaticMarkup(h(StatusCard, { eyebrow: "Your status", title: "Live", stage: 1, total: 5, dot: "positive" })), /<p class="ds-status-card__eyebrow"><span class="ds-status-dot ds-status-dot--positive" aria-hidden="true"><\/span>Your status<\/p>/);
  const panel = renderToStaticMarkup(h(ReadinessPanel, { score: 40, caption: "Window ready", meta: "Onboard by Thu 3 Dec", metaTone: "urgent", items: [] }));
  assert.match(panel, /<p class="ds-readiness__meta ds-readiness__meta--urgent"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>Onboard by Thu 3 Dec<\/p>/);
  assert.match(renderToStaticMarkup(h(ReadinessPanel, { score: 40, caption: "Window ready", meta: "x", items: [] })), /<p class="ds-readiness__meta">x<\/p>/);
  const result = renderToStaticMarkup(h(PaymentResult, { celebrate: true, title: "You're in", line: "x", details: [] }));
  assert.match(result, /class="ds-result ds-result--success ds-result--celebrate"/);
  assert.match(result, /<h1 class="ds-result__title ds-display">You&#x27;re in<\/h1>/);
});

test("PR 2: the screens' styles: one brushed surface on Home with a dark button, urgency red and positive green tones, the info tone off blue, completion on the player tokens", () => {
  const css = bare(theme);
  assert.match(css, /\.ds-action-card\{[^}]*color:var\(--brush-ink\);[^}]*var\(--brush\) padding-box,var\(--brush-rim\) border-box/);
  assert.match(css, /\.ds-action-card__button\{[^}]*background:var\(--ink-0\);color:var\(--ink\)/, "the card's button is dark");
  assert.match(css, /\.ds-stat-tile\[data-tone=urgent\] \.ds-stat-tile__value\{color:var\(--urgent\)\}/);
  assert.match(css, /\.ds-stat-tile\[data-tone=gold\] \.ds-stat-tile__value\{color:var\(--gold-text\)\}/, "stats in gold highlight, not filled");
  assert.match(css, /\.fxp-alert--info\{--alert-bg:var\(--surface-subtle\);--alert-ink:var\(--ink\)/);
  assert.match(css, /\.fxp-item--info\{--tone-bg:var\(--gold-wash\);--tone-fg:var\(--gold-text\)/);
  assert.match(css, /\.ds-completion\{--fxp-gold:inherit;--fxp-night:inherit;--ink:inherit;[^}]*\}/, "no hardcoded palette in the player frame");
  assert.match(css, /\.upload-component \.fxp-dropzone:not\(\.is-dragover,\.is-error\)\{border-style:dashed;border-color:var\(--gold-low\)/);
  assert.match(css, /\.ds-video-card__tile\{[^}]*background:var\(--gold-wash\)/, "the video tile is outlined, not solid gold");
  assert.match(css, /\.ds-result--expired \.ds-result__icon\{[^}]*color:var\(--muted\)/, "a muted lock on the released screen");
});
// ds-allow-hardcode:end

// ds-allow-hardcode:start. PR 3 (the remaining screens): the props the screens use and their scoped styles.
test("PR 3: Live's green eyebrow with a dot; the 2px step bar under a step card's row; the found chips; a positive member fact", async () => {
  const { CompletionScreen, ProgressStepsDisclosure, CheckChips, MemberFacts } = await import("../src/components");
  const live = renderToStaticMarkup(h(CompletionScreen, { eyebrow: "Onboarding complete", eyebrowTone: "positive", title: "You are live to clubs", action: h("a", { href: "/" }, "Enter") }));
  assert.match(live, /<p class="ds-completion__eyebrow ds-completion__eyebrow--positive"><span class="ds-status-dot ds-status-dot--positive" aria-hidden="true"><\/span>Onboarding complete<\/p>/);
  assert.match(live, /class="ds-completion__title ds-display"/);
  assert.match(renderToStaticMarkup(h(CompletionScreen, { eyebrow: "x", title: "y", action: null })), /<p class="ds-completion__eyebrow">x<\/p>/, "no tone, no dot");
  const steps = [{ title: "A" }, { title: "B" }, { title: "C" }, { title: "D" }];
  const bar = renderToStaticMarkup(h(ProgressStepsDisclosure, { steps, current: 1, label: "CV progress", bar: true, defaultOpen: false }));
  assert.match(bar, /<\/button><span class="ds-progress-disclosure__bar" aria-hidden="true"><div class="ds-step-bar" role="img" aria-label="Step 2 of 4"><span class="ds-step-bar__step" data-state="done"><\/span><span class="ds-step-bar__step" data-state="current"><\/span><span class="ds-step-bar__step" data-state="todo"><\/span>/);
  assert.match(renderToStaticMarkup(h(ProgressStepsDisclosure, { steps, current: 4, label: "x", bar: true, defaultOpen: false })), /(<span class="ds-step-bar__step" data-state="done"><\/span>){4}<\/div>/, "all done: every segment gold");
  assert.doesNotMatch(renderToStaticMarkup(h(ProgressStepsDisclosure, { steps, current: 1, label: "x", defaultOpen: false })), /ds-step-bar/, "no bar unless asked");
  const chips = renderToStaticMarkup(h(CheckChips, { label: "Found in your CV", items: ["Date of birth", "Height"] }));
  assert.match(chips, /^<ul class="ds-check-chips" aria-label="Found in your CV"><li class="ds-check-chips__chip"><svg [^>]*aria-hidden="true"[\s\S]*?<\/svg>Date of birth<\/li>/);
  assert.equal(renderToStaticMarkup(h(CheckChips, { label: "x", items: [] })), "");
  assert.match(renderToStaticMarkup(h(MemberFacts, { label: "x", facts: [{ label: "Investment", value: "Paid in full", tone: "positive" }] })), /<dd data-tone="positive"><span class="ds-member-facts__positive"><svg/);
});

test("PR 3: opportunity badges are outlined (Strong fit green with a dot); the Strong fit card is highlighted; the club card's Target tile can be", async () => {
  const { OpportunityBadge, OpportunityCard, ClubCard } = await import("../src/components");
  assert.equal(renderToStaticMarkup(h(OpportunityBadge, { tone: "positive" }, "Strong fit")), '<span class="ds-opportunity-badge" data-tone="positive"><span class="ds-status-dot ds-status-dot--positive" aria-hidden="true"></span>Strong fit</span>');
  assert.equal(renderToStaticMarkup(h(OpportunityBadge, null, "Sent")), '<span class="ds-opportunity-badge" data-tone="gold">Sent</span>');
  assert.match(renderToStaticMarkup(h(OpportunityCard, { title: "Sweden", highlight: true })), /<article class="ds-opportunity-card" data-open="" data-highlight="" aria-label="Sweden"><header class="ds-opportunity-card__head"><h2 class="ds-opportunity-card__title ds-display">Sweden<\/h2>/);
  assert.doesNotMatch(renderToStaticMarkup(h(OpportunityCard, { title: "Poland" })), /data-highlight/);
  const card = renderToStaticMarkup(h(ClubCard, { name: "Ana", facts: [], tiles: [{ label: "Now", title: "Club" }, { label: "Target", title: "Semi pro", highlight: true }] }));
  assert.match(card, /<li class="ds-club-tile">[\s\S]*Now/);
  assert.match(card, /<li class="ds-club-tile" data-highlight="">[\s\S]*Target/);
  const css = bare(theme);
  assert.match(css, /\.ds-opportunity-badge\[data-tone=gold\]\{background:var\(--gold-wash\);color:var\(--gold-text\);box-shadow:inset 0 0 0 1px var\(--accent\)\}/, "the gold badge is outlined, not solid");
  assert.match(css, /\.ds-opportunity-badge\[data-tone=positive\]\{background:var\(--positive-wash\);color:var\(--positive\)/);
});

test("PR 3: the screens' styles: timeline gold to the current stage, stamp countries, a metal member card, Paid in full green; no shield left (#384)", () => {
  const css = bare(theme);
  assert.match(css, /\.ds-stage-timeline__item\[data-state=done\]:not\(:last-child\)::after\{background:var\(--accent\)\}/);
  assert.match(css, /\.ds-stage-timeline__item\[data-state=current\] \.ds-stage-timeline__dot\{border-color:var\(--gold-text\);background:var\(--ink-0\)/, "the current marker is outlined, not solid gold");
  assert.match(css, /\.ds-market-card\{[^}]*outline:1px dashed/);
  assert.ok(!/shield|ds-club-card__(?:hero|facts)/.test(css), "the shield and the club card's shield hero are gone from the player frame");
  assert.ok(!readdirSync(new URL("../src/styles/", import.meta.url)).some(file => /shield/.test(file)), "the shield's stylesheet is deleted");
  assert.match(css, /\.ds-member-card__face\{[^}]*repeating-linear-gradient\(115deg/);
  assert.match(css, /\.ds-member-facts__row dd\[data-tone=positive\]\{color:var\(--positive\)\}/);
  assert.match(css, /\.ds-completion__eyebrow--positive\{[^}]*color:var\(--positive\)\}/);
  assert.match(css, /\.ds-opportunity-action:disabled\{border:1px solid var\(--btn-disabled-line\);background:var\(--btn-disabled-bg\);color:var\(--btn-disabled-ink\)\}/, "warm-grey disabled, never gold");
  assert.match(styles("progress-steps"), /\.ds-progress-disclosure__bar\{display:none\}/, "the bar shows only in the player frame");
});
// ds-allow-hardcode:end

test("issues #309, #384: the trading card (mockup frame 11) is the only layout: a brushed position tag, the name, one meta line with screen-reader labels, three tiles, a spotlight and a gold edge", async () => {
  const { ClubCard, ClubHighlight } = await import("../src/components");
  const card = renderToStaticMarkup(h(ClubCard, { heading: "How clubs see you", nameAs: "h1", name: "Jordan Hale", position: { code: "ST", name: "Striker" },
    facts: [{ label: "Age", value: "21" }, { label: "Height", value: "185 cm" }, { label: "Preferred foot", value: "" }, { label: "Nationality", value: "USA" }],
    tiles: [{ label: "Now", title: "College D1" }, { label: "Target", title: "Semi pro EU", highlight: true }, { label: "Passport", title: "Non EU" }] }));
  assert.match(card, /^<section class="ds-club-card ds-club-card--trading" aria-label="How clubs see you"><p class="ds-club-card__eyebrow">How clubs see you<\/p><div class="ds-trading-card">/);
  assert.ok(!card.includes("ds-club-card--face"), "the full card is not the face-only form");
  assert.match(card, /<span class="ds-trading-card__position" role="img" aria-label="Position: Striker" title="Striker">ST<\/span>/);
  assert.match(card, /<span class="ds-trading-card__art" aria-hidden="true"><svg/, "no photo: the silhouette");
  assert.match(card, /<h1 class="ds-trading-card__name ds-display">Jordan Hale<\/h1>/);
  assert.match(card, /<dl class="ds-trading-card__meta"><div><dt class="sr-only">Age<\/dt><dd>21<\/dd><\/div><div><dt class="sr-only">Height<\/dt><dd>185 cm<\/dd><\/div><div><dt class="sr-only">Nationality<\/dt><dd>USA<\/dd><\/div><\/dl>/, "a blank fact is left out of the line");
  assert.ok(!/shield|ds-club-card__(?:hero|facts)/.test(card), "no shield and no facts grid");
  assert.match(card, /<li class="ds-club-tile" data-highlight="">[\s\S]*Target/);
  assert.match(renderToStaticMarkup(h(ClubCard, { name: "A", facts: [], avatar: "/photo.jpg" })), /<span class="ds-trading-card__art" aria-hidden="true"><img src="\/photo.jpg" alt=""\/><\/span>/);
  const plain = renderToStaticMarkup(h(ClubCard, { name: "Ana", facts: [{ label: "Age", value: "22" }] }));
  assert.match(plain, /^<section class="ds-club-card ds-club-card--trading" aria-label="Ana player card"><div class="ds-trading-card">/, "with no options it is the trading card (the public /card page too)");
  assert.match(renderToStaticMarkup(h(ClubHighlight, { emptyText: "x", aside: h("a", { href: "/c" }, "Contact via FXP") })), /<h3 class="ds-club-highlight__title"><svg[\s\S]*?<\/svg>Highlights<span class="ds-club-highlight__aside"><a href="\/c">Contact via FXP<\/a><\/span><\/h3>/);
  const css = bare(theme);
  assert.match(css, /\.ds-trading-card__position\{background:var\(--brush\);color:var\(--brush-ink\)/, "the position as a brushed tag");
  assert.match(css, /\.ds-trading-card\{background:radial-gradient\(55% 70% at 72% 38%,rgb\(198 160 90 \/ \.2\),transparent 72%\),radial-gradient\(70% 80% at 75% 55%,rgb\(42 35 24\),var\(--ink-1\) 65%\);box-shadow:inset 0 0 0 1px var\(--hairline-gold\),inset 0 1px 0 rgb\(227 200 143 \/ \.12\)\}/, "screen 11: the warm spotlight behind the portrait and the gold hairline edge");
  assert.match(css, /:is\(\.ds-club-highlight__aside,\.ds-club-card__aside\) a\{color:var\(--gold-text\)\}/, "the Membership link in gold");
  assert.match(css, /\.ds-club-card--trading \.ds-club-tile\[data-highlight\]\{background:var\(--surface\);box-shadow:inset 0 0 0 1px var\(--gold-low\)\}/, "Target: the 3:1 gold hairline");
  assert.match(styles("club-card"), /\.ds-club-card--trading \.ds-club-card__tiles\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/, "the three tiles in a row");
  assert.match(styles("club-card"), /\.ds-club-card--trading \.ds-club-card__actions\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, "Download CV and Share card side by side");
});

test("issue #309: PaymentResult terms (the Released \"If reopened\" panel) is the one gold hairline; the offer box is neutral; the actions stack", async () => {
  const { PaymentResult } = await import("../src/components");
  const html = renderToStaticMarkup(h(PaymentResult, { align: "start", tone: "expired", title: "Offer expired", line: "x", details: [{ label: "Price", value: "1" }],
    terms: { label: "If reopened", value: "Same price, 24 hours", note: "If it expires again, you will need to speak to the team before you can join." }, action: h("button", null, "Request to reopen") }));
  assert.match(html, /<\/dl><div class="ds-result__terms"><p class="ds-result__terms-panel"><span class="ds-result__terms-label">If reopened<\/span><strong class="ds-result__terms-value">Same price, 24 hours<\/strong><\/p><p class="ds-result__terms-note">If it expires again, you will need to speak to the team before you can join\.<\/p><\/div><div class="ds-result__action">/);
  assert.ok(!renderToStaticMarkup(h(PaymentResult, { title: "t", line: "l", details: [] })).includes("ds-result__terms"), "no terms: no panel");
  assert.ok(!html.includes("ds-flip"), "no countdown on Released");
  const css = bare(theme);
  assert.match(css, /\.ds-result__terms-panel\{border-color:transparent;border-radius:var\(--inner-radius\);background:var\(--gold-wash\);box-shadow:inset 0 0 0 1px var\(--gold-low\)\}/);
  assert.match(css, /\.ds-result--expired \.ds-result__details\{[^}]*background:var\(--ink-1\);box-shadow:inset 0 0 0 1px var\(--line\)\}/, "the offer box is no longer highlighted");
  assert.match(css, /\.ds-result--expired \.ds-result__action\{display:grid;width:100%;gap:var\(--space-3\)\}/);
});

test("issue #309 QA fixes: the Strong fit hairline at 3:1, \"Request this opportunity\" on one line", () => {
  const css = bare(theme);
  assert.match(css, /\.ds-opportunity-card\[data-highlight\]\{[^}]*box-shadow:inset 0 0 0 1px var\(--gold-low\),/, "the 32% hairline was too faint");
  assert.doesNotMatch(css, /\.ds-opportunity-card\[data-highlight\]\{[^}]*rgb\(214 182 118 \/ \.32\)/);
  assert.match(css, /\.ds-opportunity-action\{[^}]*padding:0 var\(--space-3\);[^}]*letter-spacing:\.02em;[^}]*white-space:nowrap\}/);
});

// ds-allow-hardcode:start. Issue #310: the player theme on the shared sign-in screens. Test literals.
const AUTH = ":root .auth-screen.ds-player-theme[data-theme]";
const authRules = () => rules(theme).filter(([prelude]) => selectors(prelude).every(one => one.startsWith(AUTH)));

test("issue #310: AuthLayout playerTheme renders the dark player screen with no theme switch, even with themeToggle; without it the markup is unchanged", async () => {
  const { AuthLayout } = await import("../src/components/auth");
  const { ThemeProvider } = await import("../src/components/theme");
  const props = { brand: "FUTXPERFORM Portal", brandLabel: "Sign in", title: "Welcome back", description: "Your pathway starts here.", image: "/login-player.webp" };
  const themed = renderToStaticMarkup(h(ThemeProvider, { initialPreference: "light" }, h(AuthLayout, { ...props, playerTheme: true, themeToggle: true }, h("p", null, "Card"))));
  assert.match(themed, /(^|\/>)<main class="auth-screen ds-player-theme" data-theme="dark"><section class="auth-intro"/);
  assert.ok(!/theme-toggle|auth-signin__theme/.test(themed), "no light/dark switch");
  assert.match(themed, /<figure class="auth-showcase"><img src="\/login-player.webp" alt=""\/><\/figure>/, "the photo panel stays");
  assert.match(themed, /<h1 id="auth-intro-title">Welcome back<\/h1><p class="auth-description">Your pathway starts here.<\/p>/, "its copy stays, no new markup");
  const plain = renderToStaticMarkup(h(ThemeProvider, { initialPreference: "light" }, h(AuthLayout, props, h("p", null, "Card"))));
  assert.match(plain, /(^|\/>)<main class="auth-screen"><section class="auth-intro"/);
  assert.match(plain, /<div class="auth-signin__theme"><button type="button"[^>]*class="theme-toggle"/, "the default keeps its switch");
  assert.equal(plain.replace('<main class="auth-screen">', "").replace(/<div class="auth-signin__theme">.*?<\/div>/, ""), themed.replace('<main class="auth-screen ds-player-theme" data-theme="dark">', ""), "the same screen otherwise");
  const source = readFileSync(new URL("../src/components/auth.tsx", import.meta.url), "utf8");
  assert.match(source, /import \{ PLAYER_PORTAL \} from "\.\/public-layout";/, "one player portal constant, shared with PublicLayout");
  assert.match(source, /<PortalThemeProvider value=\{PLAYER_PORTAL\}>\{screen\}<\/PortalThemeProvider>/);
});

test("issue #310: the auth rules beat the saved-light and the dark auth rules, re-point their tokens to the player values and keep auth.css, glass.css and theme.css as they are", () => {
  const all = authRules();
  assert.ok(all.length >= 15, "the auth block was read");
  const overridden = [":root:not([data-theme=dark]) .auth-screen", "[data-theme=dark] .auth-screen", ":root:not([data-theme=dark]) .auth-signin__body", "[data-theme=dark] .auth-intro", "[data-theme=dark] .auth-signin"];
  for (const one of overridden) assert.ok(compare(specificity(AUTH), specificity(one)) > 0, `${AUTH} beats ${one}`);
  assert.ok(compare(specificity(`${AUTH} :is(.auth-signin__body,.auth-card.ds-glass)`), specificity(":root:not([data-theme=dark]) .auth-card.ds-glass")) > 0);
  assert.ok(compare(specificity(`${AUTH} .auth-card.ds-glass.form-card`), specificity(".ds-glass.form-card")) > 0);
  // Every token the light and the dark auth rules set on .auth-screen is set again here.
  const tokensOf = (source: string, prelude: string) => [...(new RegExp(prelude.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}").exec(source)?.[1] ?? "").matchAll(/--([\w-]+):/g)].map(match => match[1]!);
  const mine = Object.fromEntries([...(all.find(([prelude]) => prelude === AUTH)?.[1] ?? "").matchAll(/--([\w-]+):([^;]+)/g)].map(match => [match[1]!, match[2]!.trim()]));
  for (const name of [...tokensOf(styles("auth"), ":root:not([data-theme=dark]) .auth-screen"), ...tokensOf(styles("theme"), "[data-theme=dark] .auth-screen")]) assert.ok(name in mine, `--${name} is re-pointed`);
  // The values with no other player name are the player block's, so the two can't drift.
  const shell = Object.fromEntries([...(/^\.ds-player-shell,\.ds-player-menu,\.ds-player-theme\{([^}]*)\}/m.exec(styles("player-shell"))?.[1] ?? "").matchAll(/--([\w-]+):([^;]+)/g)].map(match => [match[1]!, match[2]!.trim()]));
  for (const [name, value] of Object.entries(mine)) {
    if (value.startsWith("var(")) { const target = /var\(--([\w-]+)\)/.exec(value)![1]!; assert.ok(target in shell && !(target in mine), `--${name} points at the player token --${target}`); }
    else assert.equal(value, shell[name], `--${name} is the player block's value`);
  }
  // The glass variables follow the player tokens on the backdrop and the card; the glow is gold only; the card draws the player glass with its solid fallbacks.
  const css = bare(theme);
  assert.match(css, /:root \.auth-screen\.ds-player-theme\[data-theme\] :is\(\.auth-signin__body,\.auth-card\.ds-glass\)\{--glass-tint:inherit;--glass-rgb:inherit;--glass-alpha:inherit;--glass-solid:inherit;--glass-edge:inherit;--glass-top:inherit;--glass-shadow:inherit;--glow-gold:inherit;--glow-gold-alpha:inherit;--sheen-alpha:inherit\}/);
  const glow = all.find(([prelude]) => prelude.endsWith(".auth-signin__body::before"))?.[1] ?? "";
  assert.match(glow, /rgb\(198 160 90 \/ var\(--glow-gold-alpha\)\)/);
  assert.ok(!/glow-teal|47 125 128/.test(glow), "no teal");
  assert.match(css, /\[data-theme\] \.auth-card\.ds-glass\.form-card\{border-color:transparent;\s*background:linear-gradient\(150deg,[^}]*var\(--grain\),rgb\(var\(--glass-rgb\) \/ var\(--glass-alpha\)\);/);
  assert.match(css, /@supports not \(\(backdrop-filter:blur\(1px\)\) or \(-webkit-backdrop-filter:blur\(1px\)\)\)\{:root \.auth-screen\.ds-player-theme\[data-theme\] \.auth-card\.ds-glass\.form-card\{background:var\(--glass-solid\)\}\}/);
  assert.match(css, /@media \(prefers-reduced-transparency:reduce\)\{:root \.auth-screen\.ds-player-theme\[data-theme\] \.auth-card\.ds-glass\.form-card\{background:var\(--glass-solid\);-webkit-backdrop-filter:none;backdrop-filter:none\}\}/);
  assert.match(styles("glass"), /@media \(prefers-reduced-transparency:reduce\)\{[^\n]*\.auth-signin__body\)::before\{display:none\}/, "the glow still goes under reduced transparency (glass.css)");
  // Panels, type, links, alerts.
  assert.match(css, /\[data-theme\] \.auth-intro\{background:var\(--ink-1\);border-right:1px solid var\(--line\)\}/);
  assert.match(css, /\[data-theme\] \.auth-intro h1\{font-family:var\(--font\);font-weight:800;text-transform:uppercase;letter-spacing:-\.035em;/, "the display type, by CSS");
  assert.match(css, /\[data-theme\] :is\(\.auth-form-links a,\.auth-switch a,\.auth-legal a\)\{color:var\(--gold-text\);/);
  assert.match(css, /\[data-theme\] :is\(\.auth-form-links a,\.auth-switch a,\.auth-legal a\):is\(:hover,:focus-visible\)\{text-decoration:underline;/);
  assert.match(css, /\[data-theme\] \.fxp-alert--error\{--alert-bg:var\(--error-surface\);--alert-ink:var\(--urgent\);/);
  assert.match(css, /\[data-theme\] \.fxp-alert--success\{--alert-bg:var\(--success-surface\);--alert-ink:var\(--positive\);/);
  assert.match(css, /\[data-theme\] \.fxp-alert:is\(\.fxp-alert--error,\.fxp-alert--success\) \.fxp-alert__title\{color:var\(--alert-ink\)\}/, "the title in the tone, not the muted p");
  // No animation of its own: the brushed button's sheen and icon moves already stop under reduced motion (the test above).
  for (const [, body] of all) assert.ok(!/animation/.test(body), "no new animation");
  for (const name of ["auth", "glass", "theme"]) assert.ok(!styles(name).includes("ds-player-theme"), `${name}.css not edited for the player`);
  // Every shared sign-in route renders through PortalAuthLayout; nothing in the portal uses AuthLayout directly.
  for (const route of ["login", "reset-password", "change-password", "accept-invite"]) {
    assert.match(readFileSync(new URL(`../../../portal/src/app/(auth)/${route}/page.tsx`, import.meta.url), "utf8"), /<PortalAuthLayout /, `/${route}`);
  }
});
// ds-allow-hardcode:end

// Issue #272: the portal preview's frame and the Sample tag.
test("PreviewFrame: the back link and the switcher (the current area marked), the sharp banner, then the paid view, inert; SampleBlock tags its block", () => {
  const areas = [{ id: "home", label: "Home", icon: "home", href: "/p?preview=home" }, { id: "me", label: "Me", icon: "user", href: "/p?preview=me" }] as const;
  const html = renderToStaticMarkup(h(PreviewFrame, { banner: "Preview · Unlocks when your payment lands", areas, current: "me", back: h("a", { href: "/p" }, "Back to Home"), onLockedTap: () => undefined },
    h("button", { type: "button" }, "Paid action")));
  assert.match(html, /^<section class="ds-preview-frame" aria-label="Preview: Me"><div class="ds-preview-frame__top"><a href="\/p">Back to Home<\/a><nav class="ds-preview-frame__areas" aria-label="Preview areas">/);
  assert.match(html, /<a class="ds-preview-frame__area" href="\/p\?preview=home"><svg[^>]*>.*?<\/svg>Home<\/a><a class="ds-preview-frame__area" href="\/p\?preview=me" aria-current="page">/);
  assert.match(html, /<p class="ds-preview-frame__banner"><svg[^>]*>.*?<\/svg>Preview · Unlocks when your payment lands<\/p><div class="ds-preview-frame__view"><div class="ds-preview-frame__inert" inert=""><div class="ds-quiet-primaries"><button type="button">Paid action<\/button><\/div><\/div><\/div><\/section>$/, "inert, with the paid view's gold made quiet (QuietPrimaries)");
  assert.equal(renderToStaticMarkup(h(SampleBlock, null, "x")), '<div class="ds-sample-block"><span class="ds-sample-badge">Sample</span>x</div>');
});
