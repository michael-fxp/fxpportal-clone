// Issue #171: the player's own frame, the progress ring, the step strip, the pinned main action and the shared copy button. Markup and CSS checks; the 375px layout is checked in the browser (portal e2e).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar, BankAccountTabs, BankDetailsList, CopyButton, CopyValue, JourneyTracker, NextStepCard, PlayerShell, PlayerTabBar, PrimaryAction, ProgressRing, copyKindFor, flagIconCode, copyText, ringFraction } from "../src/components";

const css = readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8");

test("the player shell (issues #368, #384): the journey tracker under the top bar, then the trading card face; no shield, journey card, next-step row, progress bar, sidebar, breadcrumbs or search", () => {
  const tracker = h(JourneyTracker, { steps: [{ id: "a", title: "Payment", state: "done" }, { id: "b", title: "CV", state: "current" }, { id: "c", title: "Video", state: "upcoming" }] });
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", initials: "AP", tabs: h(PlayerTabBar, { tabs: [{ label: "Home", href: "/h", icon: "home", current: true }, { label: "Me", href: "/p", icon: "user" }] }), tracker }, h("p", null, "Body")));
  assert.match(html, /<div class="ds-player-shell ds-player-shell--tabs" data-theme="dark">/);
  assert.match(html, /<\/header><div class="ds-player-shell__tracker"><nav class="ds-journey" aria-label="Your journey">.*?<\/nav><\/div><section class="ds-player-shell__hero ds-glass-backdrop" aria-label="Your profile"><div class="ds-trading-card ds-player-shell__face"><span class="ds-trading-card__art" aria-hidden="true"><svg[^>]*>.*?<\/svg><\/span><div class="ds-trading-card__id"><strong class="ds-trading-card__name ds-display">Alex Player<\/strong><\/div><\/div><\/section><main/);
  assert.ok(!/ds-player-card__(head|portrait|plate|avatar|position|steps|next)|ds-next-card|ds-player-strip|ds-progress-disclosure/.test(html), "no old card parts, journey card or next-step row");
  assert.equal([...html.matchAll(/class="ds-journey"/g)].length, 1, "one tracker");
  assert.equal([...html.matchAll(/class="ds-trading-card /g)].length, 1, "one card face");
  assert.ok(!/progressbar|ds-player-card__progress|ds-player-card__bar/.test(html), "no progress bar");
  assert.ok(!/ds-trading-card__position|ds-position-pitch|rating|ds-player-stat|shield/.test(html), "no position without a position; no rating or stat grid; no shield");
  assert.ok(!/ds-trading-card__(stats|stat|highlight|actions)/.test(html), "the face only: no tiles, highlight or actions");
  assert.match(html, /<header class="ds-player-shell__top"><span class="ds-player-shell__balance" aria-hidden="true"><\/span><span class="ds-player-shell__brand">.*?<\/span><span class="ds-player-shell__end"><\/span><\/header>/);
  assert.ok(!/ds-trading-card__meta|ds-player-card__banner|ds-player-stat|ds-ring/.test(html), "no country line without countries; no banner, ring or stats");
  assert.match(html, /<nav class="ds-player-tabs" aria-label="Pages">.*?<a href="\/h" class="ds-player-tabs__tab" aria-current="page">.*?Home.*?<a href="\/p" class="ds-player-tabs__tab">/);
  assert.ok(!/app-sidebar|breadcrumb|search|Go to page/i.test(html));
  assert.match(html, /<main id="main" class="ds-player-shell__main"/);
  // Without the hero (My profile, the payment step) the tracker still shows.
  const bare = renderToStaticMarkup(h(PlayerShell, { name: "A", card: false, tracker }, null));
  assert.match(bare, /<\/header><div class="ds-player-shell__tracker"><nav class="ds-journey"/);
  assert.ok(!/ds-player-shell__hero/.test(bare));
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

test("eligible countries: the card face names the first passport country on its meta line; compact mode keeps all flags in PlayerIdentity", () => {
  assert.equal(flagIconCode({ code: "PH", name: "Philippines" }), "ph");
  assert.equal(flagIconCode({ code: "GB", name: "England" }), "gb-eng");
  assert.equal(flagIconCode({ code: "GB", name: "Wales" }), "gb-wls");
  assert.equal(flagIconCode({ code: "GB", name: "United Kingdom" }), "gb");
  assert.equal(flagIconCode({ code: "GBR", name: "Nowhere" }), "");
  const home = renderToStaticMarkup(h(PlayerShell, { name: "Alex", countries: [{ code: "GB", name: "England" }, { code: "it", name: "Italy" }, { code: "", name: "Nowhere" }] }, null));
  assert.match(home, /<dl class="ds-trading-card__meta"><div><dt class="sr-only">Nationality<\/dt><dd>England<\/dd><\/div><\/dl>/);
  assert.ok(!/Italy|Nowhere/.test(home), "the face names the first country only");
  const compact = renderToStaticMarkup(h(PlayerShell, { name: "Alex", compact: true, countries: [{ code: "GB", name: "England" }, { code: "it", name: "Italy" }, { code: "", name: "Nowhere" }] }, null));
  assert.match(compact, /<div class="ds-player-id__text"><strong class="ds-player-id__name">Alex<\/strong><div class="ds-player-id__meta"><ul class="ds-player-id__flags" role="list" aria-label="Eligible countries"><li><span class="ds-player-id__flag fi fi-gb-eng" role="img" aria-label="England" title="England"><\/span><\/li><li><span class="ds-player-id__flag fi fi-it" role="img" aria-label="Italy" title="Italy"><\/span><\/li><\/ul><\/div><\/div>/);
});

test("the position: the card face renders the code as a brushed tag with the full name for screen readers; compact keeps the inline row", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex", position: { code: "CM", name: "Central Midfielder" }, actions: h("button", null, "Bell") }, null));
  assert.match(html, /<div class="ds-trading-card ds-player-shell__face"><span class="ds-trading-card__position" role="img" aria-label="Position: Central Midfielder" title="Central Midfielder">CM<\/span>/);
  assert.match(html, /<span class="ds-player-shell__end"><div class="ds-player-shell__actions"><button>Bell<\/button><\/div><\/span>/);
  assert.ok(!renderToStaticMarkup(h(PlayerShell, { name: "Alex", position: { code: "", name: "" } }, null)).includes("ds-trading-card__position"), "an empty position shows none");
  const compact = renderToStaticMarkup(h(PlayerShell, { name: "Alex", compact: true, position: { code: "CM", name: "Central Midfielder" } }, null));
  assert.match(compact, /<div class="ds-player-id__meta"><span class="ds-player-id__position" title="CM · Central Midfielder"><svg class="ds-position-pitch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" focusable="false" data-position="CM">/);
});

test("gradients only in the named brushed and glass recipes (issue #300 replaces #171's flat frame); a step screen tightens the card on a phone, keeps the stepper and hides the next step; the stepper is not sticky", () => {
  // player-shell.css: gradients only in the --page-glow (screens 07 to 12: the warm-gold glows on the page), --brush and --brush-rim token values; its rules stay flat.
  const gradedTokens = [...css.matchAll(/--([\w-]+):[^;{}]*-gradient\(/g)].map(match => match[1]);
  assert.deepEqual(gradedTokens, ["page-glow", "brush", "brush-rim"], "only the page glow and the brushed-gold tokens carry a gradient");
  assert.ok(!/[^-\w](background|background-image|border-image):[^;}]*-gradient\(/.test(css), "no gradient fill in a player-shell.css rule");
  assert.match(css, /\.ds-player-shell\{[^}]*background:var\(--page-glow\),var\(--fxp-night\)/, "the page draws the glow token over the warm near-black");
  // player-theme.css: gradients only in the named recipes.
  const theme = readFileSync(new URL("../src/styles/player-theme.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const recipes = [...theme.matchAll(/([^{}]+)\{[^{}]*-gradient\(/g)].map(match => match[1]!.trim().replace(/^@[^{]*\{/, ""));
  const named = [/\.btn-primary:not\(:disabled,\[aria-disabled=true\]\)(::after)?$/, /\.ds-glass-backdrop::before$/, /:is\(\.ds-glass,\.ds-glass\.form-card,\.card,\.ds-card,\.form-card:not\(\.receipt-slip,\.cv-card--flat,\.auth-card\)\)$/,
    /\.ds-glass--highlight$/, /\.ds-player-tabs$/, /\.ds-player-tabs__tab\[aria-current=page\]$/, /\.ds-flip__tile$/, /\.ds-step-bar__step\[data-state=current\]$/,
    // PR 2 (the paid journey screens): the brushed "One thing today" card, the "You're in" glow and brushed icon ring, the completion moment's light and brushed ring.
    /\.ds-action-card$/, /\.ds-result--celebrate$/, /\.ds-result--celebrate \.ds-result__icon$/, /\.ds-completion$/, /\.ds-completion__mark::before$/,
    // PR 3 (the remaining screens): the gold-hairline feedback and Strong fit cards, the brushed "Request this opportunity", the metal member card (the trading-card hero went with the shield, #384).
    /\.ds-feedback-card$/, /\.ds-opportunity-card\[data-highlight\]$/, /\.ds-opportunity-action:not\(:disabled\)$/, /\.ds-member-card__face$/,
    // Issue #309: the player Profile's rectangular trading card (mockup frame 11), its warm light.
    /\.ds-trading-card$/,
    // Screens 07 to 12 (the live frame): the liquid glass blocks, the gold-tinted Strong fit card, the highlights preview and the "Your next move" card.
    /^\.ds-player-shell\.ds-player-shell--live\[data-theme\] :is\(\.ds-status-card,[^)]*\)$/, /^\.ds-player-shell\.ds-player-shell--live\[data-theme\] \.ds-opportunity-card\[data-highlight\]$/,
    /^\.ds-player-shell\.ds-player-shell--live\[data-theme\] \.ds-club-highlight--preview$/, /^\.ds-player-shell\.ds-player-shell--live\[data-theme\] \.ds-upgrade$/,
    // Screens 01 to 06 (the lean onboarding frame): the liquid glass blocks, the gold-lit video card, the half-filled step segment, the guide video's warm ground and the
    // fade under the pinned main action.
    /^\.ds-player-shell\.ds-player-shell--lean\[data-theme\] :is\(\.ds-lock-tile,[^)]*\)$/, /^\.ds-player-shell\.ds-player-shell--lean\[data-theme\] \.ds-feature-video$/,
    /^\.ds-player-shell\.ds-player-shell--lean\[data-theme\] \.ds-step-segments__segment\[data-state=current\]$/, /^\.ds-player-shell\.ds-player-shell--lean\[data-theme\] \.ds-guide__media$/,
    /^\.ds-player-shell\.ds-player-shell--lean\[data-theme\] :is\(\.ds-primary-action,\.ds-wizard-panel__action\)$/,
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
  assert.ok(!/ds-player-shell--compact[^{]*ds-(journey|player-shell__tracker)[^{]*\{display:none/.test(css), "the tracker stays on a step screen");
  assert.ok(!/\.ds-(journey|player-shell__tracker)\{[^}]*sticky/.test(css), "the tracker scrolls with the page, not sticky");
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

test("issue #384: the hero's card face keeps a long name on one line with an ellipsis, as the shield did", () => {
  assert.match(css, /\.ds-player-shell__face \.ds-trading-card__name\{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/);
  assert.match(css, /\.ds-player-shell__face\{width:100%\}/);
});

test("card={false} (My profile): no player hero, so the page's own club card is the only card; bare Home renders the card face without an empty glass card; compact keeps PlayerIdentity", () => {
  const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", initials: "AP", card: false }, h("p", null, "Body")));
  assert.ok(!/ds-player-shell__hero|ds-trading-card|ds-player-id|ds-player-card|Alex Player/.test(html));
  assert.match(html, /<main id="main" class="ds-player-shell__main" tabindex="-1"><p>Body<\/p><\/main>/);
  const bare = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player" }, null));
  assert.match(bare, /<section class="ds-player-shell__hero ds-glass-backdrop" aria-label="Your profile"><div class="ds-trading-card ds-player-shell__face">.*?<strong class="ds-trading-card__name ds-display">Alex Player<\/strong><\/div><\/div><\/section>/, "without steps the card face renders without an empty glass card");
  assert.ok(!/ds-player-card/.test(bare), "no empty glass card without steps");
  const compact = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", compact: true }, null));
  assert.match(compact, /<div class="ds-player-card ds-glass"><div class="ds-player-card__section ds-player-card__identity"><div class="ds-player-id">.*?<\/div><\/div><\/div><\/section>/, "compact step screens keep PlayerIdentity inside the card");
  assert.ok(!/ds-trading-card/.test(compact), "no card face in compact mode");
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

test("issue #563: topBar keeps the top bar on a live screen (logo, the back slot on the left, the actions on the right) with no tracker or hero; without back the left cell stays empty", () => {
  const live = renderToStaticMarkup(h(PlayerShell, { name: "Ada", live: true, topBar: true, tracker: h("p", null, "TRACKER"), back: h("a", { href: "/player/messages" }, "All messages"), actions: h("button", null, "Bell") }, h("p", null, "Page")));
  assert.match(live, /class="ds-player-shell ds-player-shell--top ds-player-shell--lean ds-player-shell--live"/);
  assert.match(live, /<header class="ds-player-shell__top"><span class="ds-player-shell__balance ds-player-shell__back"><a href="\/player\/messages">All messages<\/a><\/span><span class="ds-player-shell__brand">/);
  assert.match(live, /<div class="ds-player-shell__actions"><button>Bell<\/button><\/div>/);
  assert.doesNotMatch(live, /TRACKER|ds-player-shell__hero/, "no tracker or hero with the live top bar");
  const list = renderToStaticMarkup(h(PlayerShell, { name: "Ada", live: true, topBar: true }, h("p", null, "Page")));
  assert.match(list, /<header class="ds-player-shell__top"><span class="ds-player-shell__balance" aria-hidden="true"><\/span>/);
  assert.doesNotMatch(renderToStaticMarkup(h(PlayerShell, { name: "Ada", live: true }, h("p", null, "Page"))), /ds-player-shell__top|--top/, "other live screens keep no top bar");
  assert.match(css, /\.ds-player-shell\.ds-player-shell--top \.ds-player-shell__brand :is\(a,\.ds-player-shell__logo,\.brand-logo\)\{border-radius:50%;corner-shape:round\}/, "the round logo");
  assert.match(css, /\.ds-player-shell__back a\{[^}]*color:var\(--gold-text\)/, "the gold back link");
});
