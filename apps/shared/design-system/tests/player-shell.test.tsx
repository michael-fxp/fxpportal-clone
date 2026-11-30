// Issue #171: the player's own frame, the progress ring, the step strip, the pinned main action and the shared copy button. Markup and CSS checks; the 375px layout is checked in the browser (portal e2e).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar, BankAccountTabs, BankDetailsList, CopyButton, CopyValue, NextStepCard, PlayerShell, PlayerStepStrip, PlayerTabBar, PrimaryAction, ProgressRing, copyKindFor, flagIconCode, copyText, ringFraction } from "../src/components";

const css = readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8");

test("the player shell: standalone centred shield above the glass journey/next-step card on Home, no progress bar, sidebar, breadcrumbs or search", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", initials: "AP", next: "CV", tabs: h(PlayerTabBar, { tabs: [{ label: "Home", href: "/h", icon: "home", current: true }, { label: "Me", href: "/p", icon: "user" }] }), steps: h(PlayerStepStrip, { steps: [{ id: "a", title: "Payment", state: "done" }, { id: "b", title: "CV", state: "current" }, { id: "c", title: "Video", state: "locked" }], selected: "b", onSelect: () => undefined }) }, h("p", null, "Body")));
  assert.match(html, /<div class="ds-player-shell ds-player-shell--tabs" data-theme="dark">/);
  assert.match(html, /<section class="ds-player-shell__hero ds-glass-backdrop" aria-label="Your profile"><article class="ds-shield-card ds-player-shell__shield" data-accent="gold" aria-label="Alex Player">.*?<strong class="ds-shield-card__name" title="Alex Player">Alex Player<\/strong>.*?<\/article><div class="ds-player-card ds-glass"><div class="ds-player-card__section ds-player-card__steps">/);
  assert.ok(!/ds-player-card__(head|portrait|plate|avatar|position)/.test(html), "no old card parts");
  assert.match(html, /<\/article><div class="ds-player-card ds-glass"><div class="ds-player-card__section ds-player-card__steps"><section class="ds-progress-disclosure ds-progress-disclosure--flush ds-player-strip" data-state="auto" aria-label="Your journey">.*?<\/section><\/div><div class="ds-player-card__section ds-player-card__next"><div class="ds-next-card">.*?<\/div><\/div><\/div><\/section><main/);
  assert.ok(!/progressbar|Progress|ds-player-card__progress|ds-player-card__bar/.test(html), "no progress bar");
  assert.ok(!/ds-shield-card__position|ds-position-pitch|rating|ds-player-stat/.test(html), "no position without a position; no rating or stat grid");
  assert.match(html, /<header class="ds-player-shell__top"><span class="ds-player-shell__balance" aria-hidden="true"><\/span><span class="ds-player-shell__brand">.*?<\/span><span class="ds-player-shell__end"><\/span><\/header>/);
  assert.ok(!/ds-shield-card__flag|ds-player-card__banner|ds-player-stat|ds-ring|>Journey</.test(html), "no flag without countries; no banner, ring, journey line or stats");
  assert.match(html, /<div class="ds-next-card">.*?Next step.*?<strong class="ds-next-card__title">CV<\/strong>/);
  assert.match(html, /<nav class="ds-player-tabs" aria-label="Pages">.*?<a href="\/h" class="ds-player-tabs__tab" aria-current="page">.*?Home.*?<a href="\/p" class="ds-player-tabs__tab">/);
  assert.match(html, /class="ds-player-shell ds-player-shell--tabs"/);
  // Closed row: the step on screen, its count and the caret; no marker or number prefix. Open: the label, then the steps as a list in a nav.
  assert.match(html, /<span class="ds-progress-disclosure__label">Your journey<\/span><span class="ds-progress-disclosure__summary"><span class="ds-progress-disclosure__title" data-state="current">CV<\/span><span class="ds-progress-disclosure__count"><span aria-hidden="true"> · <\/span>2 of 3<span class="sr-only">, Current step<\/span>/);
  assert.ok(!/ds-progress-disclosure__marker/.test(html));
  // Open: the same ProgressSteps list as the sub-steps, vertical, in a nav; reachable stops are buttons, the one on screen has aria-current, locked ones are text.
  assert.match(html, /class="ds-progress-disclosure__panel"><nav class="ds-player-strip__nav" aria-label="Your steps"><ol class="progress-steps progress-steps--vertical" role="list" aria-label="Your journey">/);
  assert.match(html, /<li class="progress-step progress-step--current progress-step--after-complete"><button type="button" class="progress-step__button" aria-current="step"><span class="progress-step__marker" aria-hidden="true">2<\/span><span class="progress-step__text"><span class="progress-step__title">CV<span class="sr-only">, Current step<\/span>/);
  assert.match(html, /progress-step--complete"><button type="button" class="progress-step__button"><span class="progress-step__marker" aria-hidden="true"><svg/);
  assert.match(html, /<li class="progress-step progress-step--upcoming progress-step--locked"><span class="progress-step__marker" aria-hidden="true">3<\/span><span class="progress-step__text"><span class="progress-step__title">Video<span class="sr-only">, Locked/);
  assert.equal([...html.matchAll(/<button type="button" class="progress-step__button"/g)].length, 2);
  assert.ok(!/ds-player-strip__(items|step|marker)/.test(html), "no list of its own");
  assert.ok(!/app-sidebar|breadcrumb|search|Go to page/i.test(html));
  assert.match(html, /<main id="main" class="ds-player-shell__main"/);
});

test("the player avatar has local artwork tied to the account ID and falls back to initials without a seed", () => {
  const renderAvatar = (name: string, seed?: string) => renderToStaticMarkup(h(Avatar, { name, seed, art: "player" }));
  const image = (html: string) => html.match(/src="(data:image\/svg\+xml[^"]+)"/)?.[1];
  const first = image(renderAvatar("Alex Player", "player-01"));
  assert.ok(first);
  const svg = decodeURIComponent(first);
  assert.match(svg, /viewBox="0 0 980 980"/);
  assert.doesNotMatch(svg, /c9a050/i);
  assert.equal(image(renderAvatar("Updated Name", "player-01")), first);
  assert.notEqual(image(renderAvatar("Alex Player", "player-02")), first);
  assert.match(renderAvatar("Alex Player", " "), /role="img" aria-label="Alex Player">AP<\/span>/);
  assert.match(renderAvatar("Alex Player"), /role="img" aria-label="Alex Player">AP<\/span>/);
});

test("brand colours, 16px body text, 44px tap targets and the main action pinned to the bottom on a phone", () => {
  // Issue #300 replaced #171's gold #C9A050 on night #091418 with the premium matte gold on warm near-black.
  assert.match(css, /--fxp-gold:#c6a05a;--fxp-night:#0a0908/);
  assert.match(css, /font-size:max\(1em,16px\)/);
  assert.match(css, /min-height:44px/);
  assert.match(css, /\.ds-copy\{[^}]*width:44px;height:44px/);
  assert.match(css, /\.ds-player-shell--tabs :is\(\.ds-primary-action,\.ds-wizard-panel__action\)\{padding-bottom:var\(--island-space\)\}/);
  assert.match(css, /@media \(max-width:640px\)\{\s*\.ds-player-shell :is\(\.ds-primary-action,\.ds-wizard-panel__action\)\{position:sticky;bottom:0/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/player-shell\.css";/);
  assert.equal(renderToStaticMarkup(h(PrimaryAction, null, h("button", null, "Go"))), '<div class="ds-primary-action"><button>Go</button></div>');
});

test("eligible-country flags: shield uses the first passport country and round flag; compact mode keeps all flags in PlayerIdentity", () => {
  assert.equal(flagIconCode({ code: "PH", name: "Philippines" }), "ph");
  assert.equal(flagIconCode({ code: "GB", name: "England" }), "gb-eng");
  assert.equal(flagIconCode({ code: "GB", name: "Wales" }), "gb-wls");
  assert.equal(flagIconCode({ code: "GB", name: "United Kingdom" }), "gb");
  assert.equal(flagIconCode({ code: "GBR", name: "Nowhere" }), "");
  const home = renderToStaticMarkup(h(PlayerShell, { name: "Alex", countries: [{ code: "GB", name: "England" }, { code: "it", name: "Italy" }, { code: "", name: "Nowhere" }] }, null));
  assert.match(home, /<span class="ds-shield-card__flag fi fi-gb-eng fis" role="img" aria-label="England" title="England"><\/span>/);
  assert.match(home, /<span class="ds-shield-card__country" title="England">England<\/span>/);
  const compact = renderToStaticMarkup(h(PlayerShell, { name: "Alex", compact: true, countries: [{ code: "GB", name: "England" }, { code: "it", name: "Italy" }, { code: "", name: "Nowhere" }] }, null));
  assert.match(compact, /<div class="ds-player-id__text"><strong class="ds-player-id__name">Alex<\/strong><div class="ds-player-id__meta"><ul class="ds-player-id__flags" role="list" aria-label="Eligible countries"><li><span class="ds-player-id__flag fi fi-gb-eng" role="img" aria-label="England" title="England"><\/span><\/li><li><span class="ds-player-id__flag fi fi-it" role="img" aria-label="Italy" title="Italy"><\/span><\/li><\/ul><\/div><\/div>/);
});

test("the position: shield renders abbreviated code over mini pitch with full name for screen readers; compact keeps the inline row", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex", position: { code: "CM", name: "Central Midfielder" }, actions: h("button", null, "Bell") }, null));
  assert.match(html, /<span class="ds-shield-card__pos-code" aria-hidden="true">CM<\/span><span class="sr-only">Position: Central Midfielder<\/span><svg class="ds-position-pitch ds-shield-card__pitch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" focusable="false" data-position="CM">.*?<circle class="ds-position-pitch__dot" cx="14" cy="10" r="2\.5"><\/circle><\/svg>/);
  assert.match(html, /<span class="ds-player-shell__end"><div class="ds-player-shell__actions"><button>Bell<\/button><\/div><\/span>/);
  assert.ok(!renderToStaticMarkup(h(PlayerShell, { name: "Alex", position: { code: "", name: "" } }, null)).includes("ds-shield-card__position"), "an empty position shows none");
  const compact = renderToStaticMarkup(h(PlayerShell, { name: "Alex", compact: true, position: { code: "CM", name: "Central Midfielder" } }, null));
  assert.match(compact, /<div class="ds-player-id__meta"><span class="ds-player-id__position" title="CM · Central Midfielder"><svg class="ds-position-pitch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" focusable="false" data-position="CM">/);
});

test("gradients only in the named brushed and glass recipes (issue #300 replaces #171's flat frame); a step screen tightens the card on a phone, keeps the stepper and hides the next step; the stepper is not sticky", () => {
  // player-shell.css: gradients only in the --brush and --brush-rim token values; its rules stay flat.
  const gradedTokens = [...css.matchAll(/--([\w-]+):[^;{}]*-gradient\(/g)].map(match => match[1]);
  assert.deepEqual(gradedTokens, ["brush", "brush-rim"], "only the brushed-gold tokens carry a gradient");
  assert.ok(!/[^-\w](background|background-image|border-image):[^;}]*-gradient\(/.test(css), "no gradient fill in a player-shell.css rule");
  // player-theme.css: gradients only in the named recipes.
  const theme = readFileSync(new URL("../src/styles/player-theme.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const recipes = [...theme.matchAll(/([^{}]+)\{[^{}]*-gradient\(/g)].map(match => match[1]!.trim().replace(/^@[^{]*\{/, ""));
  const named = [/\.btn-primary:not\(:disabled,\[aria-disabled=true\]\)(::after)?$/, /\.ds-glass-backdrop::before$/, /:is\(\.ds-glass,\.ds-glass\.form-card,\.card,\.ds-card,\.form-card:not\(\.receipt-slip,\.cv-card--flat,\.auth-card\)\)$/,
    /\.ds-glass--highlight$/, /\.ds-player-tabs$/, /\.ds-player-tabs__tab\[aria-current=page\]$/, /\.ds-flip__tile$/, /\.ds-step-bar__step\[data-state=current\]$/,
    // PR 2 (the paid journey screens): the brushed "One thing today" card, the "You're in" glow and brushed icon ring, the completion moment's light and brushed ring.
    /\.ds-action-card$/, /\.ds-result--celebrate$/, /\.ds-result--celebrate \.ds-result__icon$/, /\.ds-completion$/, /\.ds-completion__mark::before$/,
    // PR 3 (the remaining screens): the gold-hairline feedback and Strong fit cards, the brushed "Request this opportunity", the trading-card hero, the metal member card.
    /\.ds-feedback-card$/, /\.ds-opportunity-card\[data-highlight\]$/, /\.ds-opportunity-action:not\(:disabled\)$/, /\.ds-club-card__hero$/, /\.ds-member-card__face$/,
    // Issue #309: the player Profile's rectangular trading card (mockup frame 11), its warm light.
    /\.ds-trading-card$/,
    // Issue #310: the player sign-in screens, the gold-only ambient glow behind the card and the card's player glass (the player glass rule skips .auth-card).
    /^:root \.auth-screen\.ds-player-theme\[data-theme\] \.auth-signin__body::before$/, /^:root \.auth-screen\.ds-player-theme\[data-theme\] \.auth-card\.ds-glass\.form-card$/];
  assert.ok(recipes.length >= named.length, "every recipe found");
  for (const selector of recipes) assert.ok(named.some(name => name.test(selector)), `a gradient outside the named recipes: ${selector}`);
  const glass = readFileSync(new URL("../src/styles/glass.css", import.meta.url), "utf8");
  const start = glass.indexOf("/* glass:start"), end = glass.indexOf("/* glass:end */");
  assert.ok(start >= 0 && end > start, "one marked glass block in glass.css");
  const graded = [...glass.slice(start, end).matchAll(/([^{}]+)\{[^{}]*-gradient\(/g)].map(match => match[1]!.trim());
  assert.deepEqual(graded, [":is(.ds-glass-backdrop,.auth-signin__body)::before", ".ds-glass,.ds-glass.form-card"], "only the ambient backdrop and the glass card's sheen");
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/glass\.css";/);
  assert.match(css, /\.ds-player-shell \.ds-show-more__content\[data-clipped\]\{-webkit-mask-image:none;mask-image:none\}/);
  assert.match(css, /\.ds-player-shell--compact \.ds-player-card__next\{display:none\}/);
  assert.ok(!/ds-player-shell--compact[^{]*ds-player-(strip|card__steps)[^{]*\{display:none/.test(css), "the stepper stays on a step screen");
  assert.ok(!/\.ds-player-strip\{[^}]*sticky/.test(css), "the stepper is in the card, not sticky");
  assert.match(css, /\.ds-player-card \.ds-next-card\{[^}]*background:transparent;box-shadow:none\}/);
  const html = renderToStaticMarkup(h(PlayerShell, { name: "A", compact: true }, h("p", null, "x")));
  assert.match(html, /class="ds-player-shell ds-player-shell--compact"/);
  assert.ok(!renderToStaticMarkup(h(PlayerShell, { name: "A" }, null)).includes("--compact"));
});

test("the progress ring: clamped fraction and its label", () => {
  assert.equal(ringFraction(0, 0), 0);
  assert.equal(ringFraction(7, 5), 1);
  assert.equal(ringFraction(1, 4), 0.25);
  assert.match(renderToStaticMarkup(h(ProgressRing, { done: 1, total: 4 })), /aria-label="1 of 4 steps done".*>25%</);
  assert.match(renderToStaticMarkup(h(NextStepCard, { title: "CV", onSelect: () => undefined })), /^<button type="button" class="ds-next-card">.*ds-next-card__arrow/);
  assert.match(renderToStaticMarkup(h(NextStepCard, {})), /All steps done/);
});

test("copy: what goes on the clipboard per kind, and the button's name", () => {
  assert.equal(copyText(" GB29 NWBK 6016 1331 9268 19 ", "iban"), "GB29NWBK60161331926819");
  assert.equal(copyText("1234 5678", "account"), "12345678");
  assert.equal(copyText("€2,630.00", "amount"), "2630.00");
  assert.equal(copyText("£1,234,567.50", "amount"), "1234567.50");
  assert.equal(copyText("FXP-0042"), "FXP-0042");
  assert.equal(copyKindFor("IBAN"), "iban");
  assert.equal(copyKindFor("Account number"), "account");
  assert.equal(copyKindFor("Revolut tag"), "text");
  assert.match(renderToStaticMarkup(h(CopyButton, { value: "x", label: "IBAN" })), /<button type="button" class="ds-copy" aria-label="Copy IBAN"/);
  assert.match(renderToStaticMarkup(h(CopyValue, { value: "FXP-1", label: "Payment reference" })), /ds-copy-value__text fxp-figure">FXP-1<\/span><button[^>]*aria-label="Copy Payment reference"/);
});

test("bank details: the reference, each amount and each detail have their own copy button", () => {
  const accounts = [{ currency: "EUR", primary: true, amounts: ["€1,250.00", "€1,250.00"], rows: [{ label: "IBAN", value: "DE89 3704" }, { label: "Revolut tag", value: "@fxp" }, { label: "BIC", value: "" }] }];
  const list = renderToStaticMarkup(h(BankDetailsList, { accounts, reference: "FXP-9" }));
  for (const name of ["Copy Payment reference", "Copy amount 1", "Copy amount 2", "Copy IBAN", "Copy Revolut tag"]) assert.ok(list.includes(`aria-label="${name}"`), name);
  assert.ok(!list.includes("Copy BIC"), "an empty detail is left out");
  const tabs = renderToStaticMarkup(h(BankAccountTabs, { accounts, reference: "FXP-9" }));
  for (const name of ["Copy Payment reference", "Copy amount", "Copy IBAN", "Copy Revolut tag"]) assert.ok(tabs.includes(`aria-label="${name}"`), name);
});

test("card={false} (My profile): no player hero, so the page's own standalone shield is the only shield; bare Home renders the shield without an empty glass card; compact keeps PlayerIdentity", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", initials: "AP", card: false }, h("p", null, "Body")));
  assert.ok(!/ds-player-shell__hero|ds-shield-card|ds-player-id|ds-player-card|Alex Player/.test(html));
  assert.match(html, /<main id="main" class="ds-player-shell__main" tabindex="-1"><p>Body<\/p><\/main>/);
  const bare = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player" }, null));
  assert.match(bare, /<section class="ds-player-shell__hero ds-glass-backdrop" aria-label="Your profile"><article class="ds-shield-card ds-player-shell__shield"[^>]*>.*?<\/article><\/section>/, "without steps the standalone shield renders without an empty glass card");
  assert.ok(!/ds-player-card/.test(bare), "no empty glass card without steps");
  const compact = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", compact: true }, null));
  assert.match(compact, /<div class="ds-player-card ds-glass"><div class="ds-player-card__section ds-player-card__identity"><div class="ds-player-id">.*?<\/div><\/div><\/div><\/section>/, "compact step screens keep PlayerIdentity inside the card");
  assert.ok(!/ds-shield-card/.test(compact), "no shield card in compact mode");
});

test("top bar squircles: logo container, logo image and bell button share the squircle rule with avatar; hover, pressed and focus stay in player scope", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", actions: h("button", { className: "app-icon-button fxp-bell" }, "Bell") }, null));
  assert.match(html, /<span class="ds-player-shell__brand"><span class="ds-player-shell__logo ds-squircle"><img [^>]*class="brand-logo"/);
  const squircle = ".ds-squircle,.ds-player-id__avatar,.ds-player-shell__brand a,.ds-player-shell__logo,.ds-player-shell__brand .brand-logo,.ds-player-shell__actions,.ds-player-shell__actions>*>button,.ds-player-shell__actions>button";
  assert.ok(css.includes(`${squircle}{border-radius:30%}`), "shared 30% fallback");
  assert.ok(css.includes(`@supports (corner-shape:squircle){${squircle}{border-radius:50%;corner-shape:squircle}}`), "shared corner-shape squircle");
  assert.match(css, /\.ds-player-shell__logo\{[^}]*width:40px;height:40px;overflow:hidden;background:#fff\}/);
  assert.match(css, /\.ds-player-shell__brand \.brand-logo\{width:40px;height:40px;object-fit:contain;overflow:hidden;background:#fff\}/);
  assert.ok(!/\.ds-player-shell__brand \.brand-logo\{[^}]*border-radius:50%/.test(css), "logo is not round");
  assert.ok(!/\.ds-player-shell__actions[^{]*\{[^}]*border-radius:999px/.test(css), "bell container and button are not round pills");
  assert.match(css, /\.ds-player-shell\[data-theme\] \.ds-player-shell__actions :is\(\.app-icon-button,button,a\):hover\{background:var\(--surface-subtle\);color:var\(--ink\)\}/);
  assert.match(css, /\.ds-player-shell\[data-theme\] \.ds-player-shell__actions :is\(\.app-icon-button,button,a\):is\(:active,\[aria-expanded=true\]\)\{background:var\(--btn-pressed\);color:var\(--ink\)\}/);
  assert.match(css, /\.ds-player-shell__actions :is\(button,a\):focus-visible\{outline:2px solid var\(--focus\);outline-offset:2px\}/);
  assert.match(readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8"), /\.app-sidebar__logo \.brand-logo\{[^}]*border-radius:50%/, "staff sidebar logo unchanged");
  assert.match(readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8"), /\.app-icon-button\{[^}]*border-radius:10px/, "staff icon button unchanged");
});

test("the island: one --island-space (height, offset, safe area and a gap; 0 without tabs) clears the page and the pinned actions; one tab is no island", () => {
  assert.match(css, /--island-space:0px/);
  assert.match(css, /\.ds-player-shell--tabs\{--island-space:calc\(var\(--tabbar-clear\) \+ var\(--space-3\)\)\}/);
  assert.match(css, /--tabbar-clear:calc\(var\(--tabbar-h\) \+ var\(--tabbar-inset\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.ds-player-shell__main\{padding-bottom:calc\(var\(--island-space\) \+ var\(--space-6\)\)\}/);
  assert.match(css, /\.ds-player-tabs\{position:fixed;[^}]*box-sizing:border-box;height:var\(--tabbar-h\)\}/, "the island is as tall as the room kept for it");
  assert.ok(!/tabbar-clear\) \+ var\(--space-6\)/.test(css), "no second reservation");
  assert.equal(renderToStaticMarkup(h(PlayerTabBar, { tabs: [{ label: "Home", href: "/h", icon: "home", current: true }] })), "");
  const lone = renderToStaticMarkup(h(PlayerShell, { name: "Alex", tabs: undefined }, h("p", null, "Body")));
  assert.match(lone, /<div class="ds-player-shell" data-theme="dark">/);
  assert.ok(!/ds-player-tabs/.test(lone));
});
