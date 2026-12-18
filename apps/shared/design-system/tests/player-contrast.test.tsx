// Issue #171: WCAG 2.2 AA contrast of the player shell. The ratios are computed from the token values in player-shell.css (its scoped dark theme), so a token change that breaks a pair fails here.
// Issue #300: the scoped palette is the premium black and gold (warm inks, matte gold, urgency red, positive green); the auth card's glass is computed from glass.css alone, so it is checked unchanged.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

const css = readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8");
const block = /\.ds-player-shell,\.ds-player-menu,\.ds-player-theme\{([^}]*)\}/.exec(css)?.[1] ?? "";
const tokens = Object.fromEntries([...block.matchAll(/--([\w-]+):([^;]+);/g)].map(match => [match[1], match[2].trim()]));
function resolve(name: string): string {
  let value = tokens[name];
  for (let depth = 0; value?.startsWith("var("); depth++) { assert.ok(depth < 5, name); value = tokens[/var\(--([\w-]+)/.exec(value)![1]]; }
  assert.match(value ?? "", /^#[0-9a-f]{6}$/i, `--${name} resolves to a hex colour`);
  return value;
}
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }

const TEXT = 4.5, UI = 3;
const pairs: [fg: string, bg: string, min: number, what: string][] = [
  ["ink", "surface", TEXT, "body text and names on the card"],
  ["text-secondary", "surface", TEXT, "the next-step label"],
  ["muted", "surface", TEXT, "muted text, the disclosure count, placeholders"],
  ["muted", "surface-subtle", TEXT, "muted text on a raised row (a later journey step on hover) and disabled buttons"],
  ["muted", "tabbar-bg", TEXT, "inactive tab labels and icons"],
  ["disabled-ink", "surface", TEXT, "locked stepper steps"],
  ["gold-text", "surface", TEXT, "current step title, a current disclosure title, avatar initials"],
  ["gold-text", "surface-subtle", TEXT, "initials on the avatar tile; the step on screen in the open journey list (raised row)"],
  ["success", "surface-subtle", TEXT, "a done journey step on hover (raised row)"],
  ["fxp-gold", "tabbar-bg", TEXT, "current tab label"],
  ["fxp-night", "fxp-gold", TEXT, "dark text on gold (main action, current marker, icon tile)"],
  ["fxp-night", "success", TEXT, "number on a done marker"],
  ["success", "surface", TEXT, "done step text; a complete disclosure title"],
  ["error", "surface", TEXT, "error text; an error disclosure title"],
  ["control-line", "surface", UI, "stepper connectors, upcoming markers, input and copy-button edges, flag edge"],
  ["control-line", "surface-subtle", UI, "control edges on a raised row"],
  ["control-line", "fxp-night", UI, "control edges on the page"],
  ["accent", "surface", UI, "disclosure caret, a current marker fill on the card; the selected currency tab's inset edge on its pill"],
  ["accent", "surface-subtle", UI, "the selected currency tab's inset edge against the tab strip"],
  ["fxp-night", "accent", TEXT, "the numeral on a current marker"],
  ["muted", "surface-subtle", TEXT, "inactive currency tab labels on the strip"],
  ["focus", "menu-hover", UI, "focus outline on a focused account menu row"],
  ["focus", "surface", UI, "focus outline on the account menu surface"],
  ["focus", "surface", UI, "focus ring on the card"],
  ["focus", "fxp-night", UI, "focus ring on the page"],
  ["focus", "tabbar-bg", UI, "focus ring in the tab bar"],
  ["ink", "btn-pressed", TEXT, "pressed Back, Copy and Choose file labels"],
  ["muted", "btn-pressed", UI, "pressed secondary button edge"],
  ["control-line", "surface-subtle", UI, "resting drop zone edge on its fill"],
  ["ink", "menu-surface", TEXT, "dropdown option text"],
  ["ink", "menu-hover", TEXT, "highlighted dropdown option text"],
  ["gold-text", "gold-surface", TEXT, "selected dropdown option text"],
  ["focus", "menu-surface", UI, "focus outline on the dropdown list"],
  ["control-line", "menu-surface", UI, "dropdown list edge"],
  // Owner review (#171): the player card, the centred top bar and the tab island.
  // The borderless player identity (owner review, 22 Nov) sits on the page.
  ["ink", "fxp-night", TEXT, "the player's name on the page"],
  ["text-secondary", "fxp-night", TEXT, "the position code on the page"],
  ["muted", "fxp-night", TEXT, "the position name and My profile's facts line on the page"],
  ["gold-text", "surface-subtle", TEXT, "initials on the round avatar"],
  ["control-line", "fxp-night", UI, "the mini pitch lines and the flag edges on the page"],
  ["fxp-gold", "fxp-night", UI, "the mini pitch's position dot on the page"],
  ["fxp-gold", "tab-current-bg", TEXT, "current tab label and icon on its gold-tinted pill"],
  ["focus", "tab-current-bg", UI, "focus ring on the current tab"],
  ["ink", "menu-hover", TEXT, "a hovered tab's label in the island"],
  ["control-line", "fxp-night", UI, "the tab island's edge against the page"],
  ["control-line", "surface", UI, "the tab island's edge over a card"],
];

// Liquid glass (owner, 23 Nov): the card fill is translucent, so text is checked against the worst case: the brightest glow (gold and teal at full
// strength on the page), under the tinted fill, under the top-edge sheen (white). Blur only averages, so it cannot make the backdrop brighter.
const num = (name: string) => { const value = Number(tokens[name]); assert.ok(value > 0 && value < 1, `--${name} is an alpha`); return value; };
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const over = (top: number[], alpha: number, under: number[]) => top.map((c, i) => c * alpha + under[i]! * (1 - alpha));
const toHex = (c: number[]) => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const glassCss = readFileSync(new URL("../src/styles/glass.css", import.meta.url), "utf8");
const authCss = readFileSync(new URL("../src/styles/auth.css", import.meta.url), "utf8");
const themeCss = readFileSync(new URL("../src/styles/theme.css", import.meta.url), "utf8");
const parseTokens = (source: string, pattern: RegExp) => Object.fromEntries([...((pattern.exec(source)?.[1] ?? "").matchAll(/--([\w-]+):([^;]+)/g))].map(match => [match[1], match[2].trim()]));
const glassTokens = parseTokens(glassCss, /\.ds-glass,\.ds-glass-backdrop,\.auth-signin__body\{([^}]*)\}/);
// The default auth screen (AuthLayout without playerTheme) is not in the player scope: its dark tokens are the auth block over the shared glass tokens, and --error from the dark root (theme.css).
// The player sign-in screens (issue #310) are checked at the end of this file, against the player tokens.
const rootDarkError = /:root\[data-theme=dark\]\{[^}]*--error:(#[0-9a-f]{6})/i.exec(themeCss)?.[1] ?? "";
const authDarkTokens = { error: rootDarkError, ...glassTokens, ...parseTokens(themeCss, /\[data-theme=dark\] \.auth-screen\{([^}]*)\}/) };
const authLightTokens = { ink: "#151518", "text-secondary": "#41434a", error: "#a03138", canvas: "#ededf0", ...parseTokens(authCss, /:root:not\(\[data-theme=dark\]\) \.auth-screen\{([^}]*)\}/) };
const authLightGlassTokens = parseTokens(glassCss, /:root:not\(\[data-theme=dark\]\) \.auth-signin__body,:root:not\(\[data-theme=dark\]\) \.auth-card\.ds-glass\{([^}]*)\}/);
const resolveFrom = (map: Record<string, string>, name: string): string => {
  let value = map[name];
  for (let depth = 0; value?.startsWith("var("); depth++) { assert.ok(depth < 5, name); value = map[/var\(--([\w-]+)/.exec(value)![1]]; }
  assert.match(value ?? "", /^#[0-9a-f]{6}$/i, `--${name} resolves to a hex colour`);
  return value;
};
// The player glass (issue #300): the two gold glows of the backdrop (full and .6 strength) overlapping on the page, under the warm tint, under the top sheen (taken as white, the worst case).
const page = rgb(resolve("fxp-night"));
const glowed = over(rgb(resolve("glow-gold")), num("glow-gold-alpha") * 0.6, over(rgb(resolve("glow-gold")), num("glow-gold-alpha"), page));
const glassWorst = toHex(over([255, 255, 255], num("sheen-alpha"), over(rgb(resolve("glass-tint")), num("glass-alpha"), glowed)));
// The auth card's glass, from glass.css only (gold and teal glow at full strength on the auth page, the night tint, the sheen).
const authPage = rgb(resolveFrom(authDarkTokens, "fxp-night"));
const authGlowed = over(rgb(glassTokens["glow-teal"]), Number(glassTokens["glow-teal-alpha"]), over(rgb(glassTokens["glow-gold"]), Number(glassTokens["glow-gold-alpha"]), authPage));
const authGlassWorst = toHex(over([255, 255, 255], Number(glassTokens["sheen-alpha"]), over(rgb(glassTokens["glass-tint"]), Number(glassTokens["glass-alpha"]), authGlowed)));
const lightPage = rgb(authLightTokens.canvas);
const lightGlowed = over(rgb(glassTokens["glow-teal"]), Number(authLightGlassTokens["glow-teal-alpha"]), over(rgb(glassTokens["glow-gold"]), Number(authLightGlassTokens["glow-gold-alpha"]), lightPage));
const lightGlassWorst = toHex(over(rgb(authLightGlassTokens["glass-tint"]), Number(authLightGlassTokens["glass-alpha"]), lightGlowed));

test("the shared .ds-glass recipe matches its declared tint, glow, fallbacks and auth centring", () => {
  assert.match(glassCss, /\.ds-glass,\.ds-glass\.form-card\{background:linear-gradient\(180deg,rgb\(255 255 255 \/ var\(--sheen-alpha\)\),transparent 40%\),rgb\(var\(--glass-rgb\) \/ var\(--glass-alpha\)\);-webkit-backdrop-filter:blur\(20px\) saturate\(160%\);backdrop-filter:blur\(20px\) saturate\(160%\)/);
  // Issue #300: the shared recipe (the auth card) keeps its night tint and gold/teal glow; the player scope has its own warm values (player-shell.css) and its own fill (player-theme.css).
  assert.equal(glassTokens["glass-tint"], "#0f1e23");
  assert.equal(glassTokens["glass-rgb"], rgb(glassTokens["glass-tint"]).join(" "));
  assert.equal(glassTokens["glass-solid"], "#13252b");
  assert.equal(glassTokens["glass-alpha"], ".78");
  assert.equal(glassTokens["sheen-alpha"], ".06");
  assert.equal(tokens["glass-rgb"], rgb(resolve("glass-tint")).join(" "), "the player glass rgb matches its tint");
  assert.ok(!("glow-teal" in tokens) && !("glow-teal-alpha" in tokens), "no teal glow in the player scope");
  assert.match(glassCss, /rgb\(201 160 80 \/ var\(--glow-gold-alpha\)\)/);
  assert.match(glassCss, /rgb\(47 125 128 \/ var\(--glow-teal-alpha\)\)/);
  assert.deepEqual(rgb(glassTokens["glow-gold"]), [201, 160, 80]);
  assert.deepEqual(rgb(glassTokens["glow-teal"]), [47, 125, 128]);
  assert.deepEqual(rgb(resolve("glow-gold")), [198, 160, 90], "the player glow is the matte gold");
  assert.match(glassCss, /@supports not \(\(backdrop-filter:blur\(1px\)\) or \(-webkit-backdrop-filter:blur\(1px\)\)\)\{\.ds-glass,\.ds-glass\.form-card\{background:var\(--glass-solid\)\}\}/);
  assert.match(glassCss, /@media \(prefers-reduced-transparency:reduce\)\{\.ds-glass,\.ds-glass\.form-card\{background:var\(--glass-solid\);-webkit-backdrop-filter:none;backdrop-filter:none\}:is\(\.ds-glass-backdrop,\.auth-signin__body\)::before\{display:none\}\}/);
  assert.match(authCss, /\.auth-screen\{min-height:100dvh;/);
  assert.match(authCss, /\.auth-signin\{[^}]*align-items:center;justify-content:center;min-height:100dvh;[^}]*env\(safe-area-inset-top\)[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(authCss, /@media\(max-width:1000px\)\{[^\n]*\.auth-signin\{justify-content:center;/);
  assert.match(authCss, /\.auth-card\.form-card\{[^}]*border-radius:20px/);
  assert.match(readFileSync(new URL("../src/components/auth.tsx", import.meta.url), "utf8"), /<Card className="auth-card ds-glass">/);
});
const authGlassDark: [fg: string, bg: string, min: number, what: string][] = [
  ["ink", "glass", TEXT, "auth heading, links and primary copy on dark glass"],
  ["text-secondary", "glass", TEXT, "auth form labels and secondary buttons on dark glass"],
  ["muted", "glass", TEXT, "auth description, brand sub-label and password toggle on dark glass"],
  ["error", "glass", TEXT, "auth field errors on dark glass"],
  ["control-line", "glass", UI, "auth input borders against dark glass"],
  ["control-line", "auth-input-bg", UI, "auth input borders against input fill (dark)"],
  ["ink", "auth-input-bg", TEXT, "auth input text on input fill (dark)"],
  ["muted", "auth-input-bg", TEXT, "auth input placeholders on input fill (dark)"],
  ["focus", "glass", UI, "auth focus outline on dark glass"],
  ["ink", "menu-hover", TEXT, "auth password toggle and clear button hover (dark)"],
  ["ink", "glass-solid", TEXT, "auth heading and copy on dark solid fallback"],
  ["muted", "glass-solid", TEXT, "auth muted text on dark solid fallback"],
  ["control-line", "glass-solid", UI, "auth input borders on dark solid fallback"],
];
for (const [fg, bg, min, what] of authGlassDark) {
  test(`auth dark glass: --${fg} on ${bg === "glass" ? "worst-case dark glass" : "--" + bg} >= ${min}:1 (${what})`, () => {
    const ratio = contrast(resolveFrom(authDarkTokens, fg), bg === "glass" ? authGlassWorst : resolveFrom(authDarkTokens, bg));
    assert.ok(ratio >= min, `${ratio.toFixed(2)}:1 < ${min}:1`);
  });
}
const authGlassLight: [fg: string, bg: string, min: number, what: string][] = [
  ["ink", "glass", TEXT, "auth heading, links and primary copy on light glass"],
  ["text-secondary", "glass", TEXT, "auth form labels on light glass"],
  ["muted", "glass", TEXT, "auth description and brand sub-label on light glass"],
  ["error", "glass", TEXT, "auth field errors on light glass"],
  ["control-line", "glass", UI, "auth input borders against light glass"],
  ["control-line", "auth-input-bg", UI, "auth input borders against input fill (light)"],
  ["ink", "auth-input-bg", TEXT, "auth input text on input fill (light)"],
  ["muted", "auth-input-bg", TEXT, "auth input placeholders on input fill (light)"],
  ["focus", "glass", UI, "auth focus outline on light glass"],
  ["ink", "glass-solid", TEXT, "auth heading and copy on light solid fallback"],
  ["muted", "glass-solid", TEXT, "auth muted text on light solid fallback"],
  ["control-line", "glass-solid", UI, "auth input borders on light solid fallback"],
];
for (const [fg, bg, min, what] of authGlassLight) {
  test(`auth light glass: --${fg} on ${bg === "glass" ? "worst-case light glass" : "--" + bg} >= ${min}:1 (${what})`, () => {
    const bgHex = bg === "glass" ? lightGlassWorst : bg === "glass-solid" ? authLightGlassTokens["glass-solid"] : resolveFrom(authLightTokens, bg);
    const ratio = contrast(resolveFrom(authLightTokens, fg), bgHex);
    assert.ok(ratio >= min, `${ratio.toFixed(2)}:1 < ${min}:1`);
  });
}
const glass: [fg: string, bg: string, min: number, what: string][] = [
  ["ink", "glass", TEXT, "the name and body text on the glass card"],
  ["text-secondary", "glass", TEXT, "the next-step label and position code on the glass"],
  ["muted", "glass", TEXT, "muted text, the disclosure count, the position name on the glass"],
  ["disabled-ink", "glass", TEXT, "locked journey steps on the glass"],
  ["gold-text", "glass", TEXT, "the current step title on the glass"],
  ["success", "glass", TEXT, "done step text on the glass"],
  ["error", "glass", TEXT, "error text on the glass"],
  ["control-line", "glass", UI, "connectors, markers and flag edges on the glass"],
  ["focus", "glass", UI, "focus ring on the glass"],
  ["accent", "glass", UI, "the disclosure caret on the glass"],
  ["ink", "glass-solid", TEXT, "the name on the solid fallback"],
  ["muted", "glass-solid", TEXT, "muted text on the solid fallback"],
  ["disabled-ink", "glass-solid", TEXT, "locked steps on the solid fallback"],
  ["gold-text", "glass-solid", TEXT, "the current step on the solid fallback"],
  // Issue #309: the step bar's later segments (CV and Highlights) and the gold hairlines (Strong fit card, the Released "If reopened" panel, the Profile Target tile) at 3:1.
  ["control-line", "glass", UI, "the step bar's warm-grey track on the glass card"],
  ["control-line", "glass-solid", UI, "the step bar's track on the solid fallback"],
  ["gold-low", "glass", UI, "the Strong fit card's and the If reopened panel's gold hairline on the glass"],
  ["gold-low", "glass-solid", UI, "the gold hairlines on the solid fallback"],
  ["gold-low", "surface", UI, "the Profile Target tile's gold hairline on its tile"],
  ["gold-low", "ink-1", UI, "the gold hairline on the card fill"],
];
for (const [fg, bg, min, what] of glass) {
  test(`contrast --${fg} on ${bg === "glass" ? "the worst-case glass" : "--" + bg} is at least ${min}:1 (${what})`, () => {
    const ratio = contrast(resolve(fg), bg === "glass" ? glassWorst : resolve(bg));
    assert.ok(ratio >= min, `${ratio.toFixed(2)}:1 < ${min}:1`);
  });
}

for (const [fg, bg, min, what] of pairs) {
  test(`contrast --${fg} on --${bg} is at least ${min}:1 (${what})`, () => {
    const ratio = contrast(resolve(fg), resolve(bg));
    assert.ok(ratio >= min, `${ratio.toFixed(2)}:1 < ${min}:1`);
  });
}

test("controls, markers and connectors use the 3:1 control line, not the decorative hairline", () => {
  assert.ok(contrast(resolve("line"), resolve("surface")) < UI, "the hairline stays decorative");
  const list = readFileSync(new URL("../src/styles/progress-steps.css", import.meta.url), "utf8");
  // The journey and the sub-steps share the ProgressSteps list: control-line markers and connectors, no strip of its own.
  assert.match(list, /\.progress-steps--vertical \.progress-step:not\(:last-child\)::after\{[^}]*border-left:2px dotted var\(--control-line/);
  assert.match(list, /\.progress-step__marker\{[^}]*border:1\.5px solid var\(--control-line/);
  assert.ok(!/\.ds-player-strip__(item|step|marker)/.test(css), "no separate journey list styles");
  assert.match(css, /\.ds-copy\{[^}]*border:1px solid var\(--control-line\)/);
  assert.match(css, /\.ds-player-id__flag\.fi\{[^}]*0 0 0 1px var\(--control-line\)/);
  assert.ok(!/\.progress-step--locked[^{]*\{[^}]*opacity/.test(list), "locked steps use a readable colour, not opacity");
  assert.match(list, /\.progress-steps--vertical \.progress-step__button:focus-visible\{outline:2px solid var\(--focus\);outline-offset:-2px\}/);
  const steps = readFileSync(new URL("../src/styles/progress-steps.css", import.meta.url), "utf8");
  assert.ok(!/\.ds-progress-disclosure__marker/.test(steps), "the closed row has no marker");
  assert.match(steps, /\.ds-progress-disclosure__title\[data-state=current\]\{color:var\(--gold-text/);
  assert.match(steps, /\.ds-progress-disclosure__title\[data-state=complete\]\{color:var\(--success\)\}/);
  assert.match(steps, /\.ds-progress-disclosure__title\[data-state=error\]\{color:var\(--error\)\}/);
  assert.match(steps, /\.ds-progress-disclosure--flush\{[^}]*box-shadow:none\}/);
});

test("owner review (#171): the tab island floats inset with the card corners, shrinks to its tabs, no marker above it, the logo is centred, the identity has no frame of its own and a mini pitch", () => {
  assert.match(css, /\.ds-player-tabs\{position:fixed;left:50%;bottom:calc\(var\(--tabbar-inset\) \+ env\(safe-area-inset-bottom\)\);[^}]*transform:translateX\(-50%\);width:max-content;max-width:min\(420px,calc\(100% - 2 \* var\(--space-4\)\)\);[^}]*border-radius:var\(--island-radius\);[^}]*inset 0 0 0 1px var\(--control-line\)/);
  assert.ok(!/\.ds-player-tabs__tab\[aria-current=page\]::before/.test(css), "no gold marker sticking up above the island");
  assert.match(css, /\.ds-player-tabs__tab\[aria-current=page\]\{color:var\(--gold-text\);background:var\(--tab-current-bg\)\}/, "issue #300: the gold highlight on the current tab");
  assert.match(css, /\.ds-player-tabs__tab\{[^}]*min-width:76px;min-height:44px;[^}]*border-radius:var\(--island-tab-radius\)/);
  assert.match(css, /\.ds-player-card\{[^}]*border-radius:var\(--card-radius\)/, "the card keeps the card radius token");
  assert.match(css, /--island-radius:24px;--island-tab-radius:18px;/, "screens 07 to 12: the island keeps the mockup's rounder 24px corners, its tabs 18px");
  assert.ok(!/\.ds-player-tabs[^{]*\{[^}]*border-radius:999px/.test(css), "no pill island or pill tabs");
  assert.match(css, /\.ds-player-id__meta\{display:grid;[^}]*gap:var\(--space-1\)/, "the position sits on its own line under the flags");
  assert.match(css, /\.ds-player-shell__main\{padding-bottom:calc\(var\(--island-space\) \+ var\(--space-6\)\)\}/);
  assert.match(css, /\.ds-player-shell__top\{display:grid;grid-template-columns:minmax\(44px,1fr\) auto minmax\(44px,1fr\)/);
  assert.ok(!/portrait|ds-player-card__(head|plate|position|avatar)/.test(css), "no portrait panel, name plate or chip left");
  for (const rule of [".ds-player-id{", ".ds-player-id__avatar{", ".ds-player-id__text{", ".ds-player-id__meta{", ".ds-player-id__position{"]) {
    const body = css.slice(css.indexOf(rule)).split("}")[0];
    assert.ok(!/background:(?!var\(--surface-subtle\))|border:|box-shadow/.test(body), `${rule} has no box, border or frame`);
  }
  assert.match(css, /\.ds-position-pitch\{[^}]*color:var\(--control-line\)\}/);
  assert.match(css, /\.ds-position-pitch__dot\{fill:var\(--fxp-gold\)\}/);
  assert.ok(!/ds-player-shell__account/.test(css), "no account button");
  for (const rule of [".ds-player-tabs{", ".ds-player-tabs__tab{", ".ds-player-id{", ".ds-player-id__meta{", ".ds-player-id__position{", ".ds-player-shell__top{"]) {
    const body = css.slice(css.indexOf(rule)).split("}")[0];
    assert.ok(!/(gap|padding|margin)[^;]*\b(?:[1-9]|1[0-9]|2[0-9])px/.test(body), `${rule} uses scale tokens`);
  }
});

test("spacing in the player shell and progress disclosure comes from the --space-* scale", () => {
  const theme = readFileSync(new URL("../src/styles/theme.css", import.meta.url), "utf8");
  assert.match(theme, /--space-1:4px;--space-2:8px;--space-3:12px;--space-4:16px/);
  assert.match(css, /--card-pad:var\(--space-4\);--card-gap:var\(--space-3\)/);
  assert.match(css, /\.ds-player-shell\.ds-player-shell--compact\{--card-pad:var\(--space-3\);--card-gap:var\(--space-2\)\}/, "no compact radius: one 6px card radius at every width");
  for (const rule of [".ds-player-card{", ".ds-player-card__section{", ".ds-player-shell__hero{", ".ds-next-card{", ".ds-player-shell__main{"]) {
    const body = css.slice(css.indexOf(rule)).split("}")[0];
    assert.ok(!/(gap|padding|margin)[^;]*\b(?:[1-9]|1[0-9]|2[0-9])px/.test(body.replace(/max-width:\d+px/, "")), `${rule} uses scale tokens`);
  }
});

test("the winning selectors carry the contrast fixes (menu focus, currency tabs, textarea edge, current markers, placeholders)", () => {
  const steps = readFileSync(new URL("../src/styles/progress-steps.css", import.meta.url), "utf8");
  assert.match(css, /\.ds-player-shell \.ds-action-menu \[role=menuitem\]:focus-visible\{outline:2px solid var\(--focus\);outline-offset:-2px\}/);
  // Beats `:root:not([data-theme=dark]) .tab:not([aria-selected=true])` (0,4,0) in widgets.css.
  assert.match(css, /\.ds-player-shell\[data-theme\] \.tabs \.tab:not\(\[aria-selected=true\]\)\{color:var\(--muted\)\}/);
  assert.match(css, /\.ds-player-shell\[data-theme\] \.tabs \.tab\[aria-selected=true\]\{box-shadow:inset 0 0 0 2px var\(--accent\)\}/);
  assert.match(css, /\.ds-player-shell\[data-theme\] \.textarea-bare>\.textarea-bare__box:not\(:focus,\.is-focus,\[aria-invalid=true\]\)\{border-color:var\(--control-line\)\}/);
  assert.match(css, /\.ds-player-shell :is\(input,textarea\)::placeholder\{color:var\(--muted\);opacity:1\}/);
  assert.match(css, /\.ds-player-shell \.progress-step--current \.progress-step__marker\{border-color:var\(--accent\);background:var\(--gold-surface\);color:var\(--gold-text\);box-shadow:none\}/, "issue #300: the current marker is outlined, not solid gold");
  assert.ok(!/(--accent|--fxp-gold)[^;]*%,transparent/.test(css), "no translucent gold halo in the shell");
  assert.match(css, /\.ds-player-card\{[^}]*gap:var\(--card-gap\)/);
  assert.match(steps, /\.ds-player-shell \.progress-step__text\{gap:var\(--space-1\)\}/);
  assert.match(steps, /gap:18px\}/, "staff narrow lists keep the 18px row gap");
  assert.match(steps, /\.progress-step__text\{padding-top:3px\}/, "staff narrow lists keep the 3px text offset");
});

const styles = (name: string) => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), "utf8");
// Selector specificity [ids, classes, types]; :is/:not count their most specific argument.
function specificity(selector: string): number[] {
  let rest = selector, best = [0, 0, 0];
  const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
  for (let m; (m = /:(?:is|not|where)\(([^()]*)\)/.exec(rest));) {
    const inner = m[0].startsWith(":where") ? [0, 0, 0] : m[1].split(",").map(specificity).reduce((a, b) => (a.join() > b.join() ? a : b));
    best = add(best, inner); rest = rest.replace(m[0], " ");
  }
  const classes = (rest.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  return add(best, [(rest.match(/#[\w-]+/g) ?? []).length, classes, 0]);
}
const wins = (a: number[], b: number[]) => a.join() >= b.join();

test("pressed buttons in the shell use a dark fill, not the light root's resolved --btn-pressed", () => {
  // The root value resolves against the light root's tokens before the shell inherits it (about #dcdde0): 1.23:1 under --ink.
  assert.match(styles("button"), /:root\{[^}]*--btn-pressed:color-mix\(in srgb,var\(--surface-subtle\) 90%,var\(--ink\)\)/);
  const lightPressed = "#dcdde0";
  assert.ok(contrast(resolve("ink"), lightPressed) < TEXT, "the light value fails, so the shell must override");
  assert.equal(tokens["btn-pressed"], "var(--menu-hover)");
  assert.match(styles("button"), /\.btn-secondary:active,\.btn-secondary\.is-pressed\{background:var\(--btn-pressed\)[^}]*color:var\(--ink\)\}/);
  assert.ok(contrast(resolve("ink"), resolve("btn-pressed")) >= TEXT);
});

test("the shell's upload and secondary-button edges win the cascade over the dark hairline rules", () => {
  const index = styles("index");
  assert.ok(index.indexOf("./player-shell.css") > index.indexOf("./widgets.css"), "player-shell.css loads after widgets.css");
  assert.ok(index.indexOf("./player-shell.css") > index.indexOf("./button.css"));
  const widgets = /\[data-theme=dark\] \.upload-component \.fxp-dropzone,\[data-theme=dark\] \.upload-zone\{[^}]*border-color:var\(--line\)\}/.exec(styles("widgets"));
  assert.ok(widgets, "the widgets.css hairline rule");
  const rule = /(\.ds-player-shell \.upload-component \.fxp-dropzone:not\(\.is-dragover,\.is-error\)),(\.ds-player-shell \.upload-zone:not\(\.is-dragover,\.is-error\))\{border-color:var\(--control-line\)\}/.exec(css);
  assert.ok(rule, "the shell drop zone rule");
  assert.ok(wins(specificity(rule[1]), specificity("[data-theme=dark] .upload-component .fxp-dropzone")));
  assert.ok(wins(specificity(rule[2]), specificity("[data-theme=dark] .upload-zone")));
  const secondary = /(\.ds-player-shell \.btn-secondary:not\(:disabled,\[aria-disabled=true\]\))\{border-color:var\(--control-line\)\}/.exec(css);
  assert.ok(secondary);
  for (const base of [".btn-secondary", ".btn-secondary:hover", ".btn-secondary.is-hover"]) assert.ok(wins(specificity(secondary[1]), specificity(base)), base);
  const pressed = /(\.ds-player-shell \.btn-secondary:not\(:disabled,\[aria-disabled=true\]\):is\(:active,\.is-pressed\))\{border-color:var\(--muted\)\}/.exec(css);
  assert.ok(pressed);
  assert.ok(wins(specificity(pressed[1]), specificity(secondary[1])) && css.indexOf(pressed[0]) > css.indexOf(secondary[0]));
  assert.ok(contrast(resolve("control-line"), resolve("surface-subtle")) >= UI && contrast(resolve("control-line"), resolve("surface")) >= UI);
});

test("a portaled player dropdown (the CV form's foot; issue #180 removed the payment-reason one) carries player tokens and a visible focus outline", () => {
  const form = readFileSync(new URL("../../../portal/src/components/cv-answers-form.tsx", import.meta.url), "utf8");
  assert.match(form, /<Dropdown name="personal.foot".*menuClassName="ds-player-menu"/);
  assert.match(readFileSync(new URL("../src/components/dropdown.tsx", import.meta.url), "utf8"), /className=\{cx\("fxp-dropdown__menu"[^}]*menuClassName\)\}/);
  assert.match(css, /\.ds-player-shell,\.ds-player-menu,\.ds-player-theme\{--ink-0/, "the menu gets the shell tokens outside the shell");
  const focus = /(\.ds-player-menu \.fxp-dropdown__option:is\(\[data-highlighted\],\.is-highlighted,:focus-visible\))\{outline:2px solid var\(--focus\);outline-offset:-6px\}/.exec(css);
  assert.ok(focus, "focus outline rule");
  assert.ok(wins(specificity(focus[1]), specificity(".fxp-dropdown__option:focus")), "beats the onboarding.css outline:none");
  const highlight = /(\.ds-player-menu \.fxp-dropdown__option:is\(\[data-highlighted\],\.is-highlighted,:hover\))\{background:var\(--menu-hover\);color:var\(--ink\)\}/.exec(css);
  assert.ok(highlight);
  assert.ok(wins(specificity(highlight[1]), specificity("[data-theme=dark] .fxp-dropdown__option[data-highlighted]")));
  assert.ok(wins(specificity(".ds-player-menu .fxp-dropdown__option"), specificity("[data-theme=dark] .fxp-dropdown__option")));
  assert.match(css, /\.ds-player-menu\.fxp-dropdown__menu\{background:var\(--menu-surface\);color:var\(--ink\)/);
  assert.ok(contrast(resolve("focus"), resolve("menu-hover")) >= UI && contrast(resolve("ink"), resolve("menu-hover")) >= TEXT);
});

test("staff progress steps keep their pre-#171 spacing; token spacing is scoped to the shell", () => {
  const steps = styles("progress-steps");
  assert.match(steps, /\n\.progress-step__text\{display:grid;gap:2px;min-width:0\}/);
  assert.match(steps, /\n {2}\.progress-step:not\(:last-child\)::after\{[^}]*bottom:-14px;/);
  assert.match(steps, /\n {2}\.progress-steps--compact \.progress-step\{flex-direction:column;align-items:center;gap:6px;padding:0 2px;text-align:center\}/);
  assert.match(steps, /\.ds-player-shell \.progress-step:not\(:last-child\)::after\{bottom:calc\(var\(--space-1\) - var\(--space-4\)\)\}/);
  assert.match(steps, /\.ds-player-shell \.progress-steps--compact \.progress-step\{gap:var\(--space-2\);padding:0 var\(--space-1\)\}/);
  const portal = readFileSync(new URL("../../../portal/src/app/globals.css", import.meta.url), "utf8");
  assert.ok(!/\.pay-wizard__card\{[^}]*clamp\(/.test(portal), "payment cards use discrete --space-* padding");
  assert.match(portal, /\.pay-wizard__card\{[^}]*padding:var\(--space-5\)/);
  assert.match(portal, /@media\(min-width:641px\)\{\.pay-wizard__card\{padding:var\(--space-6\)\}/);
  // Player scope: the card tokens replace the --space-5/--space-6 breakpoint padding (kept above for other callers).
  assert.match(css, /\.ds-player-shell \.pay-wizard__card\{padding:var\(--card-pad\)\}/);
  assert.ok(!/pay-wizard__steps-card/.test(css + portal), "no separate step-bar card: the stepper is the card's flush head");
  assert.match(css, /\.ds-player-shell \.pay-wizard__card\{gap:var\(--card-gap\)\}/);
  assert.ok(wins(specificity(".ds-player-shell .pay-wizard__card"), specificity(".pay-wizard__card")), "beats the media-query padding");
});

test("before hydration the mobile disclosure row shows the title and count", () => {
  const steps = styles("progress-steps");
  const media = steps.slice(steps.indexOf("@media(max-width:640px){"));
  assert.match(media, /\n {2}\.ds-progress-disclosure\[data-state=auto\] \.ds-progress-disclosure__summary\{display:block\}/);
  assert.ok(!/\.ds-progress-disclosure\[data-state=auto\]\s+\.ds-progress-disclosure\[data-state=auto\]/.test(steps), "no self-descendant selector");
  // Beats the hidden-summary rule outside the media query.
  assert.ok(wins(specificity(".ds-progress-disclosure[data-state=auto] .ds-progress-disclosure__summary"), specificity(".ds-progress-disclosure:is([data-state=open],[data-state=auto]) .ds-progress-disclosure__summary")));
});

const rule = (selector: string) => {
  const at = css.indexOf(selector + "{");
  assert.ok(at >= 0, `rule ${selector}`);
  return css.slice(at + selector.length + 1).split("}")[0];
};
const ratio = (fg: string, bg: string) => contrast(resolve(fg), resolve(bg));

test("finding 1: wizard inputs, the footage drop target and the URL input use the 3:1 control line and win the cascade", () => {
  const input = ".ds-player-shell .wizard-field input:not([type=checkbox]):not([aria-invalid=true])";
  assert.match(rule(input), /border-color:var\(--control-line\)/);
  assert.ok(wins(specificity(input), specificity("[data-theme=dark] .wizard-field input:not([type=checkbox])")), "beats theme.css (0,3,1)");
  assert.match(styles("theme"), /\[data-theme=dark\] \.wizard-field :is\(input,select,textarea\)\[aria-invalid=true\]\{border-color:var\(--error\)\}/, "error edge stays");
  const slot = ".ds-player-shell .ds-file-slot:not(.is-dragging,.is-error)";
  assert.match(rule(slot), /border-color:var\(--control-line\)/);
  assert.ok(wins(specificity(slot), specificity(".ds-file-slot")));
  assert.match(styles("footage"), /\.ds-file-slot\.is-dragging\{border-color:var\(--accent\)/, "drag edge stays");
  const url = ".ds-player-shell .ds-file-slot .ds-file-slot__url:not([aria-invalid=true])";
  assert.match(rule(url), /border-color:var\(--control-line\)/);
  assert.ok(wins(specificity(url), specificity(".ds-file-slot .ds-file-slot__url")));
  assert.ok(ratio("control-line", "surface") >= UI && ratio("control-line", "fxp-night") >= UI);
});

test("finding 2: the chosen CV segment has a 2px gold inset edge, hover included", () => {
  const on = ".ds-player-shell .fxp-joined-group.ds-segmented>button[data-state=on]";
  const hover = on + ":hover:not(:disabled)";
  assert.match(css, new RegExp(`${on.replace(/[.[\]()>:]/g, "\\$&")},${hover.replace(/[.[\]()>:]/g, "\\$&")}\\{box-shadow:inset 0 0 0 2px var\\(--accent\\)\\}`));
  assert.ok(wins(specificity(on), specificity(".fxp-joined-group.ds-segmented>button[data-state=on]")));
  assert.match(styles("item"), /\.fxp-joined-group>button:focus-visible\{[^}]*outline:2px solid var\(--focus\)/, "keyboard outline stays");
  assert.ok(ratio("accent", "surface") >= UI && ratio("accent", "gold-surface") >= UI, "edge against the unselected segment and its own fill");
});

test("finding 3: the portaled bell card gets the player palette and its hovers pass AA", () => {
  const ds = readFileSync(new URL("../src/components/notifications.tsx", import.meta.url), "utf8");
  assert.match(ds, /<PopoverContent className=\{cx\("fxp-bell__card", cardClassName\)\}/);
  const shell = readFileSync(new URL("../../../portal/src/components/player-portal-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /<NotificationsBell cardClassName="ds-player-menu" \/>/);
  assert.match(rule(".ds-player-menu.fxp-bell__card"), /background:var\(--menu-surface\);color:var\(--ink\)/);
  const hover = ".ds-player-menu.fxp-bell__card :is(a.fxp-notices__link:hover,.fxp-bell__all:hover,.fxp-bell__mark:hover:not(:disabled))";
  assert.match(rule(hover), /background:var\(--menu-hover\)/);
  assert.ok(wins(specificity(hover), specificity("[data-theme=dark] .fxp-bell__card a.fxp-notices__link:hover")));
  assert.ok(ratio("accent", "menu-hover") >= TEXT, "Mark all as read on hover");
  assert.ok(ratio("ink", "menu-hover") >= TEXT && ratio("muted", "menu-hover") >= TEXT && ratio("muted", "menu-surface") >= TEXT);
  assert.ok(ratio("disabled-ink", "menu-surface") >= TEXT, "disabled Mark all as read");
});

test("finding 4: disabled text uses --disabled-ink at full opacity", () => {
  for (const selector of [".ds-player-shell :is(.field:has(:disabled),.field.is-disabled)", ".ds-player-shell .textarea-bare>textarea.textarea-bare__box:disabled", ".ds-player-shell :is(.ds-footage-row__remove,.ds-file-slot__switch):disabled", ".ds-player-menu .fxp-dropdown__option[aria-disabled=true]"])
    assert.match(rule(selector), /opacity:1;color:var\(--disabled-ink\)/, selector);
  assert.match(rule(".ds-player-shell :is(input,textarea):disabled::placeholder"), /color:var\(--disabled-ink\);opacity:1/);
  assert.match(rule(".ds-player-shell .fxp-joined-group>button:disabled"), /opacity:1/);
  const segment = ".ds-player-shell .fxp-joined-group>button:disabled:not([data-state=on])";
  assert.match(rule(segment), /color:var\(--disabled-ink\)/);
  assert.ok(wins(specificity(segment), specificity(".fxp-joined-group>button:disabled")));
  const option = ".ds-player-menu .fxp-dropdown__option[aria-disabled=true]";
  assert.ok(wins(specificity(option), specificity(".fxp-dropdown__option[aria-disabled=true]")));
  assert.ok(css.indexOf(option) > css.indexOf(".ds-player-menu .fxp-dropdown__option:is([data-highlighted]"), "after the hover rule");
  assert.ok(wins(specificity(".ds-player-shell .wizard-field :is(input,textarea,select):disabled"), specificity("[data-theme=dark] .wizard-field input:disabled")));
  for (const bg of ["surface", "surface-subtle", "menu-surface", "menu-hover"]) assert.ok(ratio("disabled-ink", bg) >= TEXT, bg);
  assert.ok(ratio("gold-text", "gold-surface") >= TEXT, "a selected disabled segment keeps its gold text");
});

test("finding 5: payment and footage spacing in the player flow is on the 4px scale", () => {
  assert.match(rule(".ds-player-shell .upload-component .fxp-dropzone"), /^padding:var\(--space-6\) var\(--space-4\)$/);
  assert.match(rule(".ds-player-shell .tabs:not(.tabs--underline)"), /^padding:var\(--space-1\)$/);
  assert.match(rule(".ds-player-shell .tabs:not(.tabs--underline) .tab"), /^padding:var\(--space-2\) var\(--space-5\)$/);
  assert.ok(wins(specificity(".ds-player-shell .tabs:not(.tabs--underline) .tab"), specificity(".tab")));
  assert.match(rule(".ds-player-shell .ds-file-slot"), /gap:var\(--space-2\);padding:var\(--space-3\)/);
  const portal = readFileSync(new URL("../../../portal/src/app/globals.css", import.meta.url), "utf8");
  assert.match(portal, /\.ds-player-shell \.pay-review__file>span:last-child\{gap:var\(--space-1\)\}/);
  assert.match(styles("onboarding"), /\.tab\{[^}]*padding:9px 23px/, "staff tabs unchanged");
  assert.match(styles("onboarding"), /\.upload-component \.fxp-dropzone\{[^}]*padding:26px 18px/, "staff drop zone unchanged");
});

// Review 8/10 (#171): portaled layers, content over images, tone icons on a light root, card gaps.
const hex = (a: string, b: string) => contrast(a, b);
const ds = (path: string) => readFileSync(new URL(`../src/components/${path}`, import.meta.url), "utf8");
const portalFile = (path: string) => readFileSync(new URL(`../../../portal/src/${path}`, import.meta.url), "utf8");

test("review 1: CV dropdowns, the PDF zoom list and every portaled layer in the shell carry the player palette", () => {
  const form = portalFile("components/cv-answers-form.tsx");
  assert.match(form, /<Dropdown name="personal\.foot"[^\n]*menuClassName="ds-player-menu"/);
  assert.match(form, /<Dropdown name=\{`languages\.\$\{index\}\.level`\}[^\n]*menuClassName="ds-player-menu"/);
  const frame = ds("pdf-modal-frame.tsx");
  assert.match(frame, /menuClassName=\{cx\("ds-pdf-modal__zoom-menu", zoomMenuClassName\)\}/);
  assert.match(ds("pdf-modal.tsx"), /zoomMenuClassName=\{zoomMenuClassName\}/);
  assert.match(portalFile("components/cv-card.tsx"), /<CvPdfModal title="Your CV"[^\n]*zoomMenuClassName="ds-player-menu"/);
  assert.ok(!/zoomMenuClassName/.test(portalFile("components/cv-review-detail.tsx")), "the staff viewer keeps the root palette");
  // The sweep: dialogs, select lists, popovers (date picker, phone, selection, bell) and tooltips read the shell's portal theme.
  assert.match(ds("player-shell.tsx"), /<PortalThemeProvider value=\{PLAYER_PORTAL\}>/);
  assert.match(ds("player-shell.tsx"), /className: "ds-player-menu", theme: "dark"/);
  for (const file of ["ui/dialog.tsx", "ui/select.tsx", "ui/popover.tsx", "ui/tooltip.tsx"])
    assert.match(ds(file), /data-theme=\{portal\["data-theme"\]\} className=\{cn\(portal\.className, className\)\}/, file);
  // The focus outline on the list now resolves to player tokens on any root.
  assert.match(rule(".ds-player-menu .fxp-dropdown__option:is([data-highlighted],.is-highlighted,:focus-visible)"), /outline:2px solid var\(--focus\)/);
  assert.ok(ratio("focus", "menu-hover") >= UI && ratio("focus", "menu-surface") >= UI);
  // A portaled dialog: the player surface, 3:1 edges; beats modal.css.
  const dialog = ".modal.ds-player-menu[data-theme]";
  assert.match(rule(dialog), /--line:var\(--control-line\);[^}]*background:var\(--surface\);color:var\(--ink\)/);
  assert.ok(wins(specificity(dialog), specificity("[data-theme=dark] .modal")));
  assert.ok(ratio("control-line", "surface") >= UI && hex("#b4b0a6", resolve("surface")) >= TEXT && hex("#d9d4c7", resolve("surface")) >= TEXT);
  assert.match(styles("modal"), /\.modal\{width:min\(480px[^}]*background:#fff/, "staff dialog unchanged");
});

test("review 2: footage focus and upload progress sit on an opaque night perimeter, not on image pixels", () => {
  const ring = ".ds-player-shell .ds-thumb-button:focus-visible::after";
  assert.match(rule(ring), /box-shadow:inset 0 0 0 2px var\(--fxp-night\),inset 0 0 0 4px var\(--focus\)/);
  assert.match(rule(ring), /z-index:2/);
  assert.match(rule(".ds-player-shell .ds-thumb-button:focus-visible"), /outline:none/);
  assert.ok(wins(specificity(".ds-player-shell .ds-thumb-button:focus-visible"), specificity(".ds-thumb-button:focus-visible")));
  assert.equal(ratio("focus", "fxp-night").toFixed(2), "12.25");
  const bar = ".ds-player-shell .ds-file-slot__frame>.ds-file-slot__bar";
  assert.match(rule(bar), /top:calc\(100% \+ var\(--space-1\)\);bottom:auto;[^}]*background:var\(--fxp-night\)/);
  assert.ok(wins(specificity(bar), specificity(".ds-file-slot__bar")));
  assert.match(rule(".ds-player-shell .ds-file-slot__frame>.ds-file-slot__bar>span"), /background:var\(--fxp-gold\)/);
  assert.match(rule(".ds-player-shell .ds-file-slot__frame:has(>.ds-file-slot__bar)"), /overflow:visible/);
  assert.equal(ratio("fxp-gold", "fxp-night").toFixed(2), "8.13");
  assert.match(rule(".ds-player-shell :is(.ds-thumb__play,.ds-thumb__length)"), /background:var\(--fxp-night\);color:var\(--ink\)/);
  assert.ok(ratio("ink", "fxp-night") >= TEXT, "length chip text");
  const footage = styles("footage");
  assert.match(footage, /\.ds-thumb-button:focus-visible\{outline:2px solid var\(--focus\);outline-offset:-2px\}/, "staff ring unchanged");
  assert.match(footage, /\.ds-file-slot__bar\{position:absolute;right:0;bottom:0;left:0;overflow:hidden;height:5px;background:color-mix/, "staff bar unchanged");
});

test("review 3: bell tone icons use the dark pairs on any root and pass AA", () => {
  const tones: [string, string, string][] = [["success", "#91e7b5", "#17382a"], ["danger", resolve("error"), resolve("error-surface")], ["info", "#9dc2f5", "#17294a"], ["warning", resolve("gold-text"), resolve("gold-surface")], ["neutral", resolve("text-secondary"), resolve("surface-subtle")]];
  for (const [tone, fg, bg] of tones) {
    const selector = `.ds-player-menu .fxp-notices__icon.fxp-notices__icon--${tone}`;
    assert.ok(css.includes(selector + "{"), selector);
    assert.ok(wins(specificity(selector), specificity(`[data-theme=dark] .fxp-notices__icon--${tone}`)), tone);
    assert.ok(hex(fg, bg) >= TEXT, `${tone} ${hex(fg, bg).toFixed(2)}:1`);
  }
  assert.equal(hex("#91e7b5", "#17382a").toFixed(2), "8.74");
  assert.match(styles("review"), /\.fxp-notices__icon--success\{--tone-bg:#e8f6ee;--tone-fg:var\(--success\)/, "staff tones unchanged");
});

test("review 4: CV and video cards, the CV choice stack and footage gaps are on the scale in player scope", () => {
  const portal = readFileSync(new URL("../../../portal/src/app/globals.css", import.meta.url), "utf8");
  assert.match(portal, /\.ds-player-shell :is\(\.cv-card,\.cv-card__main,\.video-step__main,\.cv-choice\)\{gap:var\(--card-gap\)\}/);
  assert.match(portal, /\.ds-player-shell :is\(\.cv-card__actions,\.cv-card__head,\.cv-choice__bar\)\{gap:var\(--space-3\)\}/);
  assert.match(portal, /\.cv-card\{display:grid;gap:14px/, "staff card gap unchanged");
  assert.match(portal, /\.cv-card__actions\{[^}]*gap:10px\}/, "staff action row unchanged");
  assert.match(rule(".ds-player-shell .fxp-bell__count"), /^padding:0 var\(--space-1\)$/);
  assert.ok(wins(specificity(".ds-player-shell .fxp-bell__count"), specificity(".fxp-bell__count")));
  assert.match(styles("app"), /\.fxp-bell__count\{[^}]*padding:0 5px/, "staff badge unchanged");
  assert.match(rule(".ds-player-shell .ds-file-slot__actions"), /gap:var\(--space-1\) var\(--space-3\)/);
  assert.match(rule(".ds-player-shell :is(.ds-thumb--link,.ds-thumb--fallback)"), /gap:var\(--space-2\)/);
  assert.match(rule(".ds-player-shell .ds-readiness__list"), /gap:var\(--space-2\)/);
  assert.match(styles("footage"), /\.ds-file-slot__actions\{[^}]*gap:4px 10px\}/, "staff footage gaps unchanged");
});

// Review 8/10, round 2 (#171): pressed fills, disabled triggers and fields, footage chips, the segmented edge, main card spacing.
const fixed = (n: number) => n.toFixed(2);

test("round 2, 1: the default ButtonGroup presses to the menu hover in player scope (Open CV, Replace my CV)", () => {
  const item = styles("item");
  assert.match(item, /\.ds-button-group\{[^}]*--bg-press:var\(--soft\)/, "staff press unchanged");
  assert.match(item, /\.ds-button-group__item:active:not\(:disabled\):not\(\.ds-button-group__text\)[^{]*\{background:var\(--bg-press\)\}/);
  assert.equal(fixed(hex(resolve("ink"), resolve("fxp-gold"))), "2.12", "the gold press fails under --ink");
  const sel = ".ds-player-shell .ds-button-group--default,.ds-player-menu .ds-button-group--default";
  assert.match(rule(sel), /^--bg-press:var\(--menu-hover\)$/);
  assert.ok(wins(specificity(".ds-player-shell .ds-button-group--default"), specificity(".ds-detail-header__actions .ds-button-group--default")));
  assert.ok(styles("index").indexOf("./player-shell.css") > styles("index").indexOf("./item.css"));
  assert.ok(ratio("ink", "menu-hover") >= 11.89, "about 11.9:1");
  assert.match(portalFile("components/cv-card.tsx"), /<ButtonGroup label="Current CV">/, "the default variant");
  // Other press, active and checked fills in the flow.
  assert.ok(ratio("gold-text", "gold-surface") >= TEXT, "joined group :active, selected segment and dropdown option");
  assert.ok(ratio("ink", "btn-pressed") >= TEXT, "secondary and clear buttons pressed");
  assert.ok(hex("#211a0c", "#b48930") >= TEXT, "primary pressed");
});

test("round 2, 2: disabled dropdown triggers and portaled dialog fields use the disabled ink", () => {
  assert.equal(fixed(hex("#b4b0a6", "#f2f4f7")), "1.96", "the light fill fails");
  const trigger = ".ds-player-shell[data-theme] .fxp-dropdown>.fxp-dropdown__trigger:disabled";
  assert.match(rule(trigger + ",.ds-player-menu[data-theme] .fxp-dropdown>.fxp-dropdown__trigger:disabled"), /background:var\(--surface-subtle\);color:var\(--disabled-ink\)/);
  for (const base of [".fxp-dropdown__trigger:disabled", "[data-theme=dark] .fxp-dropdown__trigger:disabled", ".fxp-dropdown>.fxp-dropdown__trigger", ".fxp-dropdown__trigger.is-placeholder"]) assert.ok(wins(specificity(trigger), specificity(base)), base);
  const arrow = ".ds-player-shell[data-theme] .fxp-dropdown__trigger:disabled .fxp-dropdown__arrow";
  assert.match(rule(arrow + ",.ds-player-menu[data-theme] .fxp-dropdown__trigger:disabled .fxp-dropdown__arrow"), /color:var\(--disabled-ink\)/);
  assert.ok(wins(specificity(arrow), specificity(".fxp-dropdown__trigger:disabled .fxp-dropdown__arrow")));
  assert.equal(fixed(ratio("disabled-ink", "surface-subtle")), "5.76");
  assert.match(styles("onboarding"), /\.fxp-dropdown__trigger:disabled\{background:#f2f4f7;color:#98a2b3/, "staff trigger unchanged");
  const field = ".modal.ds-player-menu :is(.field:has(:disabled),.field.is-disabled)";
  assert.match(rule(field), /opacity:1;color:var\(--disabled-ink\)/);
  assert.ok(wins(specificity(field), specificity(".field:has(:disabled)")) && wins(specificity(field), specificity("[data-theme=dark] .field:has(:disabled)")));
  assert.match(rule(".modal.ds-player-menu .textarea-bare>textarea.textarea-bare__box:disabled"), /opacity:1;color:var\(--disabled-ink\)/);
  assert.match(styles("onboarding"), /\.field:has\(:disabled\),\.field\.is-disabled\{opacity:\.48/, "staff fields unchanged");
  assert.ok(ratio("muted", "surface-subtle") >= TEXT, "the counter at full opacity");
});

test("round 2, 3: the final-video play chip is opaque night; the upload track has a 3:1 outside stroke", () => {
  const play = ".ds-player-shell .ds-media__play";
  assert.match(rule(play), /background:var\(--fxp-night\);color:var\(--ink\);filter:none/);
  assert.ok(wins(specificity(play), specificity(".ds-media__play")));
  assert.match(rule(".ds-player-shell .ds-media__duration"), /background:var\(--fxp-night\);color:var\(--ink\)/);
  assert.ok(ratio("ink", "fxp-night") >= TEXT);
  assert.match(styles("review"), /\.ds-media__play\{[^}]*color:#fff;filter:drop-shadow/, "staff glyph unchanged");
  assert.match(rule(".ds-player-shell .ds-file-slot__frame>.ds-file-slot__bar"), /box-shadow:0 0 0 1px var\(--control-line\)/);
  assert.equal(fixed(ratio("control-line", "surface")), "3.98", "stroke against the slot"); assert.ok(ratio("control-line", "fxp-night") >= UI, "stroke against the night track");
  assert.ok(ratio("fxp-night", "surface") < UI, "the night track alone is not enough");
});

test("round 2, 4: the CV segmented control's edge and dividers use the control line", () => {
  const group = ".ds-player-shell .fxp-joined-group.ds-segmented";
  assert.match(rule(group), /border-color:var\(--control-line\);box-shadow:none/);
  assert.ok(wins(specificity(group), specificity(".fxp-joined-group")));
  const divider = ".ds-player-shell .fxp-joined-group.ds-segmented>button+button";
  assert.match(rule(divider), /border-left-color:var\(--control-line\)/);
  assert.ok(wins(specificity(divider), specificity(".fxp-joined-group>button+button")));
  assert.ok(ratio("line", "surface") < UI);
  for (const bg of ["surface", "surface-subtle"]) assert.ok(ratio("control-line", bg) >= UI, bg);
  assert.match(styles("item"), /\.fxp-joined-group>button\+button\{border-left:1px solid var\(--line\)\}/, "staff dividers unchanged");
});

test("round 2, 5: main flow cards and the wizard body use --card-pad and --card-gap, compact on the shell", () => {
  const cards = ".ds-player-shell :is(.cv-card__main,.video-step__main,.settings-notifications-card,.settings-guardian-card,.settings-password-card).form-card";
  assert.match(rule(cards), /^padding:var\(--card-pad\)$/);
  assert.ok(wins(specificity(cards), specificity(".form-card")));
  assert.match(rule(".ds-player-shell .ds-wizard-panel__body"), /^gap:var\(--card-gap\)$/);
  assert.ok(wins(specificity(".ds-player-shell .ds-wizard-panel__body"), specificity(".ds-wizard-panel__body")));
  assert.match(styles("wizard-layout"), /\.ds-wizard-panel__body\{display:grid;gap:18px/, "staff wizard gap unchanged");
  assert.match(styles("onboarding"), /\.form-card\{[^}]*padding:34px/, "staff card padding unchanged");
  assert.match(portalFile("components/cv-card.tsx"), /<Card className="cv-card__main">/);
  assert.match(portalFile("components/player-wizard.tsx"), /<Card className="video-step__main">/);
  // Compact tokens sit on the shell, so the profile card and every flow card share them.
  assert.ok(!/\.ds-player-shell--compact \.ds-player-card\{[^}]*--card-pad/.test(css));
  assert.match(css, /\.ds-player-card\{[^}]*padding:var\(--card-pad\)/);
});

test("round 2, sweep: disabled ButtonGroup items use the disabled ink at full opacity", () => {
  const sel = ".ds-player-shell .ds-button-group .ds-button-group__item:is(:disabled,[aria-disabled=true])";
  assert.match(rule(sel + ",.ds-player-menu .ds-button-group .ds-button-group__item:is(:disabled,[aria-disabled=true])"), /^opacity:1;color:var\(--disabled-ink\)$/);
  assert.ok(wins(specificity(sel), specificity(".ds-button-group .ds-button-group__item:disabled")));
  for (const bg of ["surface", "menu-hover"]) assert.ok(ratio("disabled-ink", bg) >= TEXT, bg);
  assert.match(styles("item"), /\.ds-button-group \.ds-button-group__item:disabled,[^{]*\{opacity:\.5/, "staff unchanged");
});

test("review finding 1: payment review buttons and every player control use the --focus outline, not the base #64646d", () => {
  const base = /button:focus-visible,\[tabindex\]:focus-visible\{outline:2px solid (#[0-9a-f]{6})/.exec(styles("base"))![1];
  assert.ok(contrast(base, resolve("menu-hover")) < UI, "the base colour fails on a hovered row");
  const review = ".ds-player-shell :is(.pay-review__change,.pay-review__file):focus-visible";
  assert.equal(rule(review), "outline:2px solid var(--focus);outline-offset:2px");
  assert.ok(wins(specificity(review), specificity("button:focus-visible")));
  const blanket = ".ds-player-shell :is(button,a,input,select,textarea,summary,[tabindex]):focus-visible";
  assert.equal(rule(blanket + ",.ds-player-menu :is(button,a,input,select,textarea,summary,[tabindex]):focus-visible"), "outline-color:var(--focus)");
  for (const other of ["button:focus-visible", "[tabindex]:focus-visible", "[data-theme=dark] button:focus-visible"]) assert.ok(wins(specificity(blanket), specificity(other)), other);
  assert.ok(ratio("focus", "surface") >= UI && ratio("focus", "surface-subtle") >= UI);
});

test("review finding 2: the notification sound switch has a 3:1 off track on any root, an outlined on state (issue #300: no solid gold), and full opacity while saving", () => {
  assert.equal(tokens["control-off"], "var(--control-line)");
  assert.ok(ratio("control-off", "surface") >= UI, `${ratio("control-off", "surface").toFixed(2)}:1`);
  assert.equal(rule(".ds-player-shell .ds-switch:not([aria-checked=true])"), "background:var(--control-off)");
  assert.ok(wins(specificity(".ds-player-shell .ds-switch:not([aria-checked=true])"), specificity("[data-theme=dark] .ds-switch:not([aria-checked=true])")));
  // On: the selection rule (a gold-surface wash, a 2px gold edge, a gold-highlight thumb), so the switch is not a second solid-gold element next to the main action.
  assert.equal(rule(".ds-player-shell .ds-switch[aria-checked=true]"), "background:var(--gold-surface);box-shadow:inset 0 0 0 2px var(--accent)");
  assert.equal(rule(".ds-player-shell .ds-switch[aria-checked=true]>span"), "background:var(--gold-text)");
  assert.ok(ratio("gold-text", "gold-surface") >= UI, "the on thumb against its track");
  assert.ok(ratio("accent", "surface") >= UI && ratio("accent", "surface-subtle") >= UI, "the on track's edge against the card");
  assert.equal(rule(".ds-player-shell .ds-switch:disabled"), "opacity:1");
  assert.ok(wins(specificity(".ds-player-shell .ds-switch:disabled"), specificity(".ds-switch:disabled")));
});

test("review finding 3: disabled PDF zoom buttons use the disabled colours at full opacity", () => {
  const sel = ".modal.ds-player-menu .ds-pdf-modal__tool:disabled";
  assert.equal(rule(sel), "opacity:1;color:var(--disabled-ink);background:var(--surface-subtle);border-color:var(--control-line)");
  assert.ok(wins(specificity(sel), specificity(".ds-pdf-modal__tool:disabled")));
  assert.ok(ratio("disabled-ink", "surface-subtle") >= TEXT && ratio("control-line", "surface-subtle") >= UI);
});

test("review 8/10, 1: password show and copy buttons keep --ink on a dark fill on hover and press, not gold", () => {
  const sel = ".ds-player-shell :is(.auth-password-toggle,.auth-password-copy).btn:is(:hover,:active)";
  assert.match(rule(sel + ",.ds-player-menu :is(.auth-password-toggle,.auth-password-copy).btn:is(:hover,:active)"), /background:var\(--menu-hover\);color:var\(--ink\)/);
  assert.ok(wins(specificity(sel), specificity(".auth-password-toggle.btn:hover")));
  assert.ok(ratio("ink", "soft") < TEXT, "the base gold hover fails in the shell");
  assert.equal(fixed(ratio("ink", "menu-hover")), "13.87");
  assert.match(styles("auth"), /\.auth-password-toggle\.btn:hover,\.auth-password-copy\.btn:hover\{background:var\(--soft\);color:var\(--ink\)\}/, "staff hover unchanged");
});

test("review 8/10, 2: every flow card and the payment result take the card tokens; the price block gaps use --space-2", () => {
  const card = ".ds-player-shell .form-card:not(.auth-card,.receipt-slip,.cv-card--flat)";
  assert.match(rule(card), /^padding:var\(--card-pad\)$/);
  const portal = readFileSync(new URL("../../../portal/src/app/globals.css", import.meta.url), "utf8");
  for (const base of [".form-card", ".public-main>.form-card", ".users-table-card.form-card", ".cv-review--action-first .form-card"]) assert.ok(wins(specificity(card), specificity(base)), base);
  const stack = ".ds-player-shell :is(.terms-card,.pay-card,form,.onboarding-step__main).form-card";
  assert.match(rule(stack), /gap:var\(--card-gap\)/);
  assert.match(rule(stack + ">*"), /margin-block:0/);
  assert.ok(wins(specificity(stack + ">*"), specificity(".terms-card>.muted")));
  assert.match(portal, /\.terms-card>\.muted\{margin:0 0 var\(--space-5\)\}/, "portal terms spacing kept outside the shell");
  assert.match(rule(".ds-player-shell .ds-result--start"), /^padding:var\(--card-pad\)$/);
  assert.match(styles("payment"), /\.ds-result--start\{[^}]*padding:clamp\(20px,3vw,32px\)/, "staff result padding unchanged");
  assert.match(rule(".ds-player-shell :is(.ds-price,.ds-price__saving,.ds-price__rows)"), /^gap:var\(--space-2\)$/);
  assert.match(styles("payment"), /\.ds-price\{display:grid;gap:6px/, "staff price gap unchanged");
});

test("review 8/10, 3: the sound switch's saving status is muted text that passes 4.5:1", () => {
  assert.match(styles("controls"), /\.ds-switch-field__status\{color:var\(--muted\)/);
  assert.ok(ratio("muted", "surface") >= TEXT);
});

test("review 8/10, selection: player list selections carry a 2px inset accent edge, not a fill alone", () => {
  assert.ok(contrast(resolve("gold-surface"), resolve("surface")) < UI, "the gold fill alone is not enough");
  assert.ok(contrast(resolve("accent"), resolve("gold-surface")) >= UI, "edge against the selected fill");
  assert.ok(contrast(resolve("accent"), resolve("surface")) >= UI, "edge against the next row");
  assert.ok(contrast(resolve("accent"), resolve("menu-surface")) >= UI, "edge against the dropdown list");
  assert.ok(contrast(resolve("accent"), resolve("surface-subtle")) >= UI, "edge against the step list fill");
  const edge = "\\{box-shadow:inset 0 0 0 2px var\\(--accent\\)\\}";
  for (const selector of [
    /\.ds-player-menu\.phone-picker \.phone-country-option\[aria-pressed=true\]/,
    /\.ds-player-menu \.fxp-dropdown__option:is\(\[aria-selected=true\],\[data-state=checked\]\)/,
    /\.ds-player-menu \.fxp-selection__menu>\.fxp-selection__option:is\(\.is-selected,\[aria-selected=true\]\)/,
    /\.ds-player-shell \.ds-step-list \.ds-step-list__step\.is-selected/,
  ]) assert.match(css, new RegExp(selector.source + edge));
  assert.ok(wins(specificity(".ds-player-menu.phone-picker .phone-country-option[aria-pressed=true]"), specificity("[data-theme=dark] .phone-country-option[aria-pressed=true]")));
  assert.ok(wins(specificity(".ds-player-shell .ds-step-list .ds-step-list__step.is-selected"), specificity(".ds-step-list__step.is-selected")));
});

test("review 8/10, spacing: the onboarding card and footage review cards use the card tokens", () => {
  assert.match(css, /\.ds-player-shell :is\(\.terms-card,\.pay-card,form,\.onboarding-step__main\)\.form-card\{display:grid;gap:var\(--card-gap\)/);
  assert.match(css, /\.ds-player-shell :is\(\.terms-card,\.pay-card,form,\.onboarding-step__main\)\.form-card>\*\{margin-block:0\}/);
  assert.match(css, /\.ds-player-shell \.footage-review \.review-card\{padding:var\(--card-pad\)\}/);
  assert.match(css, /\.ds-player-shell \.footage-review \.review-card__strip\{gap:var\(--space-3\)\}/);
  assert.ok(wins(specificity(".ds-player-shell .footage-review .review-card"), specificity(".footage-review .review-card")));
  assert.ok(wins(specificity(".ds-player-shell .footage-review .review-card__strip"), specificity(".review-card__strip")));
});

test("focus rings on selected items sit 6px inside, clear of the 2px inset selection edge, and win the cascade", () => {
  const ring = "outline:2px solid var(--focus);outline-offset:-6px";
  const pairs: [string, string, string][] = [
    [".ds-player-menu .fxp-dropdown__option:is([data-highlighted],.is-highlighted,:focus-visible)", ".ds-player-menu .fxp-dropdown__option:is([aria-selected=true],[data-state=checked])", ".fxp-dropdown__option:focus"],
    [".ds-player-menu.phone-picker .phone-country-option:focus-visible", ".ds-player-menu.phone-picker .phone-country-option[aria-pressed=true]", ".phone-country-option:focus-visible"],
    [".ds-player-shell .ds-step-list .ds-step-list__step:focus-visible", ".ds-player-shell .ds-step-list .ds-step-list__step.is-selected", ".ds-step-list__step:focus-visible"],
    [".ds-player-shell[data-theme] .tabs:not(.tabs--underline) .tab:focus-visible", ".ds-player-shell[data-theme] .tabs .tab[aria-selected=true]", ".tabs .tab:focus-visible"],
    [".ds-player-shell .fxp-joined-group.ds-segmented>button:focus-visible", ".ds-player-shell .fxp-joined-group.ds-segmented>button[data-state=on]", ".fxp-joined-group>button:focus-visible"],
  ];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [focus, selected, base] of pairs) {
    assert.match(css, new RegExp(`${esc(focus)}\\{${esc(ring)}\\}`), focus);
    assert.match(css, new RegExp(`${esc(selected)}[^{]*\\{box-shadow:inset 0 0 0 2px var\\(--accent\\)\\}`), `selection edge kept: ${selected}`);
    assert.ok(wins(specificity(focus), specificity(base)) && specificity(focus).join() !== specificity(base).join(), `beats ${base}`);
  }
  assert.ok(css.indexOf(pairs[1][0]) > css.indexOf("outline-color:var(--focus)}"), "after the colour-only focus rule");
  // Smallest item: step list, 7px padding and 44px min-height in the shell; the ring needs 6px.
  assert.match(styles("wizard-layout"), /\.ds-step-list__step\{[^}]*padding:7px 8px/);
  assert.match(css, /\.ds-player-shell :is\(button,/, "44px min-height on shell buttons");
});

test("My Profile card and narrow label/value rows use the spacing tokens", () => {
  const portal = readFileSync(new URL("../../../portal/src/app/globals.css", import.meta.url), "utf8");
  const shared = portal.indexOf(".player-detail__body.form-card{display:grid;gap:22px");
  const player = portal.indexOf(".ds-player-shell .player-detail__body{gap:var(--card-gap)}");
  assert.ok(shared >= 0 && player > shared, "player gap after the shared 22px");
  assert.match(portal, /@media\(max-width:560px\)\{\.player-info>div\{[^}]*gap:2px\}[^@]*\.ds-player-shell \.player-info>div\{gap:var\(--space-1\)\}\}/);
});

test("card round 3: the sound switch keeps its 44x24 track and gets a 44px hit area from a pseudo-element", () => {
  const sw = ".ds-player-shell[data-theme] button.ds-switch[role=switch]";
  assert.equal(rule(sw), "min-height:0;height:24px;min-width:44px;width:44px");
  // The min-height rule is (0,3,1): :is() takes its most specific argument, input:not([type=checkbox]):not([type=radio]) (0,2,1). The switch rule is (0,4,1).
  assert.ok(css.includes(".ds-player-shell :is(button,.fxp-button,a.fxp-button,[role=tab],select,input:not([type=checkbox]):not([type=radio])){min-height:44px}"));
  assert.ok(wins(specificity(sw), [0, 3, 0]), "four classes or attributes beat the rule's three");
  assert.equal(rule(sw + "::after"), 'content:"";position:absolute;inset:-10px 0');
  assert.match(styles("controls"), /\.ds-switch\{position:relative;[^}]*width:44px;height:24px/, "the track is the positioned box");
});

test("card round 3: bank rows stack (label over a full-width value) and break words only when they cannot fit", () => {
  assert.match(rule(".ds-player-shell .ds-bank__row"), /^display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.ok(wins(specificity(".ds-player-shell .ds-bank__row"), specificity(".ds-bank__row")));
  assert.match(rule(".ds-player-shell .ds-bank__row>dd"), /text-align:left;overflow-wrap:break-word/);
  assert.match(rule(".ds-player-shell .ds-bank__row .ds-copy-value__text"), /min-width:0;overflow-wrap:break-word/);
  assert.ok(wins(specificity(".ds-player-shell .ds-bank__row .ds-copy-value__text"), specificity(".ds-copy-value__text")));
});

test("card round 3: sign-in sessions stack on a phone, with no sideways scroll", () => {
  const phone = /@media\(max-width:640px\)\{([\s\S]*?)\n\}/.exec(css.slice(css.indexOf("Sign-in sessions on a phone")))?.[1] ?? "";
  assert.match(phone, /\.ds-player-shell \.sign-in-card \.ds-table-scroll\{overflow-x:visible\}/);
  assert.match(phone, /\.ds-player-shell \.sign-in-card \.ds-record-table\{display:block;white-space:normal\}/);
  assert.match(phone, /\.ds-player-shell \.sign-in-card \.ds-record-table thead\{display:none\}/);
  assert.match(phone, /\.ds-player-shell \.sign-in-card \.ds-record-table td\{display:block;height:auto;padding:0;border:0;overflow-wrap:break-word\}/);
  assert.ok(wins(specificity(".ds-player-shell .sign-in-card .ds-record-table td"), specificity(".ds-record-table td")));
});

test("council round 10, High: the phone picker on a light root takes the dark menu fill, a 3:1 edge and readable text", () => {
  assert.equal(rule(".ds-player-menu.phone-picker"), "background:var(--menu-surface);border-color:var(--control-line);color:var(--ink)");
  assert.ok(wins(specificity(".ds-player-menu.phone-picker"), specificity(".phone-picker")));
  assert.equal(fixed(ratio("ink", "menu-surface")), "15.33");
  assert.equal(fixed(ratio("control-line", "menu-surface")), "3.74");
  assert.equal(rule(".ds-player-menu.phone-picker .phone-search::placeholder"), "color:var(--muted);opacity:1");
  assert.match(rule(".ds-player-menu.phone-picker .phone-search"), /background:var\(--surface-subtle\);color:var\(--ink\)/);
  assert.ok(ratio("muted", "surface-subtle") >= TEXT, "placeholder on the search fill");
  assert.ok(ratio("ink", "gold-surface") >= TEXT && ratio("gold-text", "gold-surface") >= TEXT, "selected row text");
  assert.ok(ratio("gold-text", "menu-hover") >= TEXT && ratio("ink", "menu-hover") >= TEXT, "hovered row text");
  assert.ok(ratio("accent", "gold-surface") >= UI && ratio("accent", "menu-surface") >= UI, "selected inset edge against the fill and the list");
  assert.equal(rule(".ds-player-menu.phone-picker .phone-country-option.phone-country-option[aria-pressed=true]"), "background:var(--gold-surface)");
  assert.ok(wins(specificity(".ds-player-menu.phone-picker .phone-country-option.phone-country-option[aria-pressed=true]"), specificity(".phone-country-option[aria-pressed=true]")));
});

test("council round 10, Low: the payment plan property list is on the spacing scale; narrow cells keep 0 padding", () => {
  assert.equal(rule(".ds-player-shell .pay-wizard__step .ds-properties"), "gap:var(--space-1)");
  assert.equal(rule(".ds-player-shell .pay-wizard__step .ds-property"), "gap:var(--space-1)");
  assert.match(css, /@media\(min-width:561px\)\{\.ds-player-shell \.pay-wizard__step \.ds-property>:is\(dt,dd\)\{padding-block:var\(--space-2\)\}\}/);
  assert.match(styles("panel"), /@media\(max-width:560px\)\{[^\n]*\.ds-property>:is\(dt,dd\)\{padding:0\}/);
});

test("screens 07 to 12 (was owner review #171): one radius rule in player scope: cards 6px (--card-radius, the mockup's --r), everything inside a card --inner-radius (the same 6px); the island its own 24px", () => {
  const progress = readFileSync(new URL("../src/styles/progress-steps.css", import.meta.url), "utf8");
  assert.match(css, /--card-radius:6px;--inner-radius:var\(--card-radius\);/);
  assert.equal((css.match(/--card-radius:/g) ?? []).length, 1, "no second (compact) card radius");
  assert.match(css.slice(css.indexOf(".ds-player-tabs{")).split("}")[0], /border-radius:var\(--island-radius\)/, "the island");
  for (const sel of [".ds-player-card{", ".ds-player-shell .player-detail__body{", ".ds-player-shell .ds-action-menu{"]) assert.match(css.slice(css.indexOf(sel)).split("}")[0], /border-radius:var\(--card-radius\)/, sel);
  assert.match(css, /\.ds-player-shell\[data-theme\] :is\(\.card,\.ds-card,\.form-card\)\{[^}]*border-radius:var\(--card-radius\)/);
  assert.match(css, /\.ds-player-shell :is\(\.ds-progress-disclosure:not\(\.ds-progress-disclosure--flush\),\.cv-card:not\(\.cv-card--flat\),\.player-next,\.ds-result--start,\.player-detail__body\.form-card\)\{border-radius:var\(--card-radius\)\}/);
  for (const sel of [".ds-next-card__icon{", ".ds-player-card .ds-next-card{"]) assert.match(css.slice(css.indexOf(sel)).split("}")[0], /border-radius:var\(--inner-radius(,12px)?\)/, sel);
  assert.match(css, /\.upload-zone,\.upload-component \.fxp-dropzone,[^{]*\)\{border-radius:var\(--inner-radius\)\}/, "the drop zone");
  assert.match(css, /\.ds-player-shell \.fxp-joined-group\{border-radius:var\(--inner-radius\)\}/, "the segmented control");
  assert.match(progress, /\.ds-progress-disclosure\{[^}]*border-radius:16px/, "staff disclosure unchanged");
  assert.match(progress, /\.progress-steps--vertical \.progress-step__button\{[^}]*border-radius:var\(--inner-radius,12px\)/, "a journey step inside the card");
  assert.match(progress, /\.ds-progress-disclosure--head\{margin:0 calc\(-1 \* var\(--card-pad,var\(--space-4\)\)\);padding:0 var\(--card-pad,var\(--space-4\)\) var\(--card-gap,var\(--space-3\)\);border-bottom:1px solid var\(--line\)\}/, "a sub-step head splits off by the card's inner divider");
  assert.match(css, /\.ds-player-shell \.ds-progress-disclosure--head\{border-radius:0\}/, "the sub-step head's divider is straight, edge to edge");
  const player = css.slice(0, css.indexOf("/* One radius rule"));
  assert.ok(!/\.ds-player-(card|tabs)[^{]*\{[^}]*border-radius:(1[3-9]|2\d)px/.test(player), "no fixed card radius left on the shell");
});

test("owner review (#171): the identity name keeps its own size; the shell's general h1 and text rules skip it", () => {
  assert.match(css, /\.ds-player-shell :is\(\.ds-wizard-panel__title,h1,h2\):not\(\.ds-player-id__name,\.ds-trading-card__name\)\{font-size:max\(1em,22px\)/);
  assert.match(css, /\.ds-player-shell :is\(p,li,dt,dd,label,td,th,\.muted,\.fxp-button,button\):not\(\.ds-player-id__name,\.ds-trading-card__name\)\{font-size:max\(1em,16px\)\}/);
  assert.match(css, /@media \(min-width:900px\)\{[^}]*\}\.ds-player-id__name\{font-size:30px\}/);
});

// Issue #384: the trading card replaced the shield everywhere (Me, the public card, the Me fallback face and the shell's hero), so its pairs carry the shield's checks.
test("the trading card: the name, meta line, position tag, Target hairline and edge pass WCAG AA on the card's inks, the warm light and the spotlight", () => {
  const theme = styles("player-theme");
  const rule = theme.slice(theme.indexOf(":is(.ds-player-shell,.ds-player-menu,.ds-player-theme) .ds-trading-card{")).split("}")[0];
  const spot = /radial-gradient\(55% 70% at (\d+)% (\d+)%,rgb\((\d+) (\d+) (\d+) \/ \.(\d+)\),transparent 72%\)/.exec(rule);
  assert.ok(spot, "the warm spotlight behind the portrait");
  const [, x, , r, g, b, alpha] = spot.map(Number);
  assert.ok(x! >= 60, "the spotlight sits behind the portrait (right side), off the name and meta column");
  const warm = /radial-gradient\(70% 80% at 75% 55%,rgb\((\d+) (\d+) (\d+)\),var\(--ink-1\) 65%\)/.exec(rule);
  assert.ok(warm, "the warm light under it fades to --ink-1");
  const warmRgb = warm.slice(1, 4).map(Number);
  const peak = toHex(over([r!, g!, b!], alpha! / 100, warmRgb));
  for (const [bg, what] of [[resolve("ink-1"), "--ink-1"], [toHex(warmRgb), "the warm light"], [peak, "the spotlight's peak"]] as const) {
    assert.ok(contrast(resolve("ink"), bg) >= TEXT, `name (--ink) on ${what}: ${contrast(resolve("ink"), bg).toFixed(2)}:1`);
  }
  for (const [bg, what] of [[resolve("ink-1"), "--ink-1"], [toHex(warmRgb), "the warm light"]] as const) {
    assert.ok(contrast(resolve("muted"), bg) >= TEXT, `meta line (--muted) on ${what}: ${contrast(resolve("muted"), bg).toFixed(2)}:1`);
  }
  for (const stop of ["brush-hi", "brush-mid", "brush-lo"]) assert.ok(contrast(resolve("brush-ink"), resolve(stop)) >= TEXT, `position tag: --brush-ink on --${stop}`);
  assert.match(rule, /box-shadow:inset 0 0 0 1px var\(--hairline-gold\)/, "the gold hairline edge (16%)");
  assert.ok(contrast(resolve("gold-low"), resolve("ink-1")) >= UI, "the Target tile's gold hairline at 3:1");
  assert.ok(contrast(resolve("gold-text"), resolve("fxp-night")) >= TEXT, "the gold eyebrow and Membership link on the page");
  assert.ok(contrast(resolve("muted"), toHex(glowed)) >= TEXT, "My profile facts line on the worst-case ambient glow under the card face");
  assert.ok(!/Arial Narrow|Liberation Sans Narrow|font-stretch/.test(styles("club-card")), "the card uses the portal fonts, not a condensed display font");
});

// Issue #300: the premium black-and-gold palette. Every text token on Ink 0, 1 and 2 and on the worst-case glass; the brushed button label on every stop of the brush;
// the urgency red and the positive green on the inks and on their badge washes; the control line at 3:1; the current tab on its tinted pill at its brightest point.
test("issue #300: the token table values are in the player scope", () => {
  const expected: Record<string, string> = { "ink-0": "#0a0908", "ink-1": "#121110", "ink-2": "#1a1815", "ink-3": "#24211d", line: "#2a2622", "fxp-gold": "#c6a05a", "gold-text": "#e3c88f", "gold-low": "#8f7238",
    urgent: "#ff5b4a", positive: "#3dd68c", ink: "#f3eee5", muted: "#a39b8e", dim: "#8c8478", "brush-hi": "#e3c88f", "brush-mid": "#c6a05a", "brush-lo": "#a8843f", "brush-ink": "#2a1f08" };
  for (const [name, value] of Object.entries(expected)) assert.equal(tokens[name], value, `--${name}`);
  assert.equal(tokens.brush, "linear-gradient(135deg,#e3c88f 0%,#c6a05a 42%,#a8843f 100%)");
  assert.equal(tokens["hairline-gold"], "rgba(214,182,118,.16)");
  assert.equal(tokens["gold-wash"], "rgba(198,160,90,.08)");
  assert.equal(tokens["urgent-wash"], "rgba(255,91,74,.12)");
  assert.equal(tokens["positive-wash"], "rgba(61,214,140,.12)");
  assert.match(tokens.grain ?? "", /^url\("data:image\/svg\+xml,.*feTurbulence/, "a film-grain token");
  for (const name of ["fxp-night", "canvas"]) assert.equal(resolve(name), tokens["ink-0"], `--${name} is Ink 0`);
  assert.equal(resolve("surface"), tokens["ink-1"]);
  assert.equal(resolve("surface-subtle"), tokens["ink-2"]);
  assert.equal(resolve("menu-hover"), tokens["ink-3"]);
  assert.equal(resolve("success"), tokens.positive);
  assert.equal(resolve("error"), tokens.urgent);
  assert.equal(resolve("accent"), tokens["fxp-gold"]);
  assert.equal(resolve("action"), tokens["fxp-gold"]);
});
const inks = ["ink-0", "ink-1", "ink-2"] as const;
const textTokens: [token: string, min: number][] = [["ink", TEXT], ["text-secondary", TEXT], ["muted", TEXT], ["dim", TEXT], ["disabled-ink", TEXT], ["gold-text", TEXT], ["fxp-gold", TEXT], ["urgent", TEXT], ["positive", TEXT]];
for (const [fg, min] of textTokens) for (const bg of inks) {
  test(`issue #300: --${fg} on --${bg} is at least ${min}:1`, () => {
    const value = contrast(resolve(fg), resolve(bg));
    assert.ok(value >= min, `${value.toFixed(2)}:1 < ${min}:1`);
  });
}
// --dim is for small print on the solid inks; on the glass it is large text only (3:1).
for (const [fg, min] of [...textTokens.filter(([token]) => token !== "dim"), ["dim", UI] as [string, number]]) {
  test(`issue #300: --${fg} on the worst-case player glass is at least ${min}:1`, () => {
    const value = contrast(resolve(fg), glassWorst);
    assert.ok(value >= min, `${value.toFixed(2)}:1 < ${min}:1`);
  });
}
test("issue #300: the brushed button label passes AA on every stop of the brush (the mockup's #3a2a0a does not on the bottom stop)", () => {
  for (const stop of ["brush-hi", "brush-mid", "brush-lo"]) assert.ok(contrast(resolve("brush-ink"), resolve(stop)) >= TEXT, `--brush-ink on --${stop}: ${contrast(resolve("brush-ink"), resolve(stop)).toFixed(2)}:1`);
  const stops = [...tokens.brush!.matchAll(/#[0-9a-f]{6}/gi)].map(match => match[0]);
  assert.deepEqual(stops, [resolve("brush-hi"), resolve("brush-mid"), resolve("brush-lo")], "the stop tokens are the brush's stops");
  assert.equal(fixed(contrast(resolve("brush-ink"), resolve("brush-lo"))), "4.65");
  assert.ok(contrast("#3a2a0a", "#b08840") < TEXT, "the mockup label fails on its own bottom stop");
});
test("issue #300: the urgency red and the positive green pass on their badge washes; the control line is 3:1 on every ink and on the glass", () => {
  assert.ok(contrast(resolve("urgent"), resolve("error-surface")) >= TEXT);
  assert.ok(contrast(resolve("positive"), resolve("success-surface")) >= TEXT);
  assert.ok(contrast(resolve("ink"), resolve("error-surface")) >= TEXT);
  for (const bg of ["ink-0", "ink-1", "ink-2"]) assert.ok(contrast(resolve("control-line"), resolve(bg)) >= UI, `--control-line on --${bg}`);
  assert.ok(contrast(resolve("control-line"), glassWorst) >= UI, "--control-line on the glass");
  assert.ok(contrast(resolve("line"), resolve("ink-1")) < UI, "the hairline stays decorative");
  assert.ok(contrast(resolve("focus"), glassWorst) >= UI && contrast(resolve("focus"), resolve("ink-0")) >= UI, "the focus outline");
});
test("issue #300: the current tab label on its pill at the pill's brightest point, and flip digits on their tile", () => {
  const pill = toHex(over(rgb(resolve("fxp-gold")), 0.16, rgb(resolve("tab-current-bg"))));
  assert.ok(contrast(resolve("gold-text"), pill) >= TEXT, `${contrast(resolve("gold-text"), pill).toFixed(2)}:1`);
  const tile = toHex(over([255, 236, 200], 0.04, rgb(resolve("surface"))));
  for (const fg of ["gold-text", "urgent"]) assert.ok(contrast(resolve(fg), tile) >= TEXT, `--${fg} on a flip tile`);
  assert.ok(contrast(resolve("brush-ink"), resolve("brush-lo")) >= TEXT, "a brushed done marker's check");
  assert.ok(contrast(resolve("gold-text"), resolve("gold-surface")) >= TEXT, "a chosen tab, option or pill");
});

// Issue #310: the player sign-in screens (AuthLayout playerTheme). player-theme.css re-points the auth tokens to the player values and the card's glass variables to the player
// glass, at a specificity that beats the saved-light rules, so the same values hold whether <html> is data-theme="light" or "dark". The worst case is computed for each root:
// the backdrop glow is gold only, at the player strength, in both (the light glass variables are overridden, checked in player-theme.test.tsx).
const themeSource = readFileSync(new URL("../src/styles/player-theme.css", import.meta.url), "utf8");
const playerAuth = Object.fromEntries([...((/:root \.auth-screen\.ds-player-theme\[data-theme\]\{([^}]*)\}/.exec(themeSource)?.[1]) ?? "").matchAll(/--([\w-]+):([^;]+)/g)].map(match => [match[1], match[2].trim()]));
const playerAuthTokens = (root: "light" | "dark") => ({ ...tokens, ...(root === "light" ? parseTokens(authCss, /:root:not\(\[data-theme=dark\]\) \.auth-screen\{([^}]*)\}/) : parseTokens(themeCss, /\[data-theme=dark\] \.auth-screen\{([^}]*)\}/)), ...playerAuth });
const authPlayer: [fg: string, bg: string, min: number, what: string][] = [
  ["ink", "glass", TEXT, "the brand, the card title and field text on the player auth glass"],
  ["text-secondary", "glass", TEXT, "field labels and the clear button on the glass"],
  ["muted", "glass", TEXT, "the brand sub-label, the card description, the password toggle and the footnote on the glass"],
  ["error", "glass", TEXT, "field errors on the glass"],
  ["gold-text", "glass", TEXT, "links (Forgot password?, Privacy Policy) on the glass"],
  ["control-line", "glass", UI, "input and secondary button edges on the glass"],
  ["control-line", "auth-input-bg", UI, "input edges against the input fill"],
  ["ink", "auth-input-bg", TEXT, "input text"],
  ["muted", "auth-input-bg", TEXT, "placeholders"],
  ["focus", "glass", UI, "the focus outline on the glass"],
  ["focus", "auth-input-bg", UI, "the focus outline on a field"],
  ["ink", "menu-hover", TEXT, "the password toggle and the clear button on hover"],
  ["ink", "glass-solid", TEXT, "copy on the solid fallback"],
  ["muted", "glass-solid", TEXT, "muted copy on the solid fallback"],
  ["control-line", "glass-solid", UI, "input edges on the solid fallback"],
  ["urgent", "error-surface", TEXT, "the error alert's title and icon"],
  ["text-secondary", "error-surface", TEXT, "the error alert's text"],
  ["positive", "success-surface", TEXT, "the success alert's title and icon"],
  ["text-secondary", "success-surface", TEXT, "the success alert's text"],
  ["gold-text", "surface-subtle", TEXT, "the info alert's icon (the #306 rule)"],
  ["ink", "surface-subtle", TEXT, "the info alert's text"],
  ["ink", "canvas", TEXT, "the headline on the page (phone, no showcase)"],
  ["ink", "ink-1", TEXT, "the headline on the showcase panel"],
  ["text-secondary", "ink-1", TEXT, "the tagline on the showcase panel"],
  ["muted", "canvas", TEXT, "the footnote and the Privacy Policy line on the page"],
  ["gold-text", "canvas", TEXT, "the Privacy Policy link on the page"],
  ["gold-text", "ink-1", TEXT, "the brand sub-label in gold highlight on the card fill"],
  ["focus", "canvas", UI, "the focus outline on the brand link"],
];
for (const root of ["light", "dark"] as const) {
  const map = playerAuthTokens(root);
  const pick = (name: string) => resolveFrom(map, name);
  // The gold glows (full and .6 strength) on the canvas, under the warm tint, under the white sheen.
  const on = rgb(pick("canvas"));
  const lit = over(rgb(pick("glow-gold")), Number(map["glow-gold-alpha"]) * 0.6, over(rgb(pick("glow-gold")), Number(map["glow-gold-alpha"]), on));
  const worst = toHex(over([255, 255, 255], Number(map["sheen-alpha"]), over(rgb(pick("glass-tint")), Number(map["glass-alpha"]), lit)));
  test(`player auth (<html data-theme="${root}">): the auth tokens resolve to the player values`, () => {
    for (const name of ["ink", "text-secondary", "muted", "line", "control-line", "focus", "surface", "surface-subtle", "menu-hover", "accent"]) assert.equal(pick(name), resolve(name), `--${name}`);
    assert.equal(pick("auth-input-bg"), resolve("ink-1"));
    assert.equal(pick("fxp-night"), resolve("ink-0"));
  });
  for (const [fg, bg, min, what] of authPlayer) {
    test(`player auth (<html data-theme="${root}">): --${fg} on ${bg === "glass" ? "the worst-case player auth glass" : "--" + bg} >= ${min}:1 (${what})`, () => {
      const ratio = contrast(pick(fg), bg === "glass" ? worst : pick(bg));
      assert.ok(ratio >= min, `${ratio.toFixed(2)}:1 < ${min}:1`);
    });
  }
  for (const stop of ["brush-hi", "brush-mid", "brush-lo"]) {
    test(`player auth (<html data-theme="${root}">): the brushed submit label on --${stop} >= 4.5:1`, () => {
      const ratio = contrast(pick("brush-ink"), pick(stop));
      assert.ok(ratio >= TEXT, `${ratio.toFixed(2)}:1`);
    });
  }
}
