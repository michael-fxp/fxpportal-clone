// The auth shell (AuthLayout and its parts): the markup every signed-out screen is built from, and the stylesheet facts that make it one shell at every width. Colour pairs: player-contrast.test.tsx.
// ds-allow-hardcode:start. A test file: the literal sizes here are the expected CSS it asserts.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthAction, AuthCard, AuthDivider, AuthFieldRow, AuthFormLinks, AuthLayout, AuthNotice } from "../src/components/auth";

const css = readFileSync(new URL("../src/styles/auth.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const media = { sources: [{ type: "image/avif" as const, srcSet: "/h-400.avif 400w, /h-798.avif 798w" }, { type: "image/webp" as const, srcSet: "/h-400.webp 400w, /h-798.webp 798w" }], src: "/h-798.webp", width: 798, height: 813, sizes: "(min-width: 1000px) 58vw, 100vw", alt: "Two football players" };
const features = [{ icon: "video-camera" as const, title: "Match Reels", description: "Edited for scouts" }, { icon: "shield" as const, title: "Club Opportunities", description: "Researched openings" }, { icon: "chat-dots" as const, title: "Team Support", description: "1-on-1 guidance" }];
const layout = (children = h("p", null, "Card")) => renderToStaticMarkup(h(AuthLayout, { brand: "FUTXPERFORM", brandHref: "/login", media, statement: { title: "Your pathway starts here.", description: "One place." }, features, footer: h("span", null, "Footer"), label: "Sign in" }, children));

test("the layout renders every slot: brand, photo, card, statement with its features, footer", () => {
  const html = layout();
  assert.match(html, /<header class="auth-shell__brand"><a class="auth-brand" href="\/login"><img [^>]*alt=""[^>]*\/><span>FUTXPERFORM<\/span><\/a><\/header>/, "the logo is decorative, the name names the link");
  assert.match(html, /<main class="auth-shell__main" aria-label="Sign in"><p>Card<\/p><\/main>/);
  assert.match(html, /<h2 class="auth-statement__title">Your pathway starts here\.<\/h2><p class="auth-statement__description">One place\.<\/p>/);
  assert.equal(html.match(/<li class="auth-feature">/g)?.length, 3);
  for (const text of ["Match Reels", "Edited for scouts", "Club Opportunities", "Researched openings", "Team Support", "1-on-1 guidance"]) assert.ok(html.includes(text), text);
  assert.match(html, /<footer class="auth-shell__footer"><span>Footer<\/span><\/footer>/);
  assert.match(html, /<div class="auth-shell__grain" aria-hidden="true"><\/div>/, "the grain is decoration");
  assert.doesNotMatch(html, /<h1/, "the card's title is the h1, not the layout's");
});

test("the photo is a picture of AVIF then WebP with its own width and height, loads first, and is preloaded with the same srcset and sizes", () => {
  const html = layout();
  assert.match(html, /<picture><source type="image\/avif" srcSet="\/h-400\.avif 400w, \/h-798\.avif 798w" sizes="\(min-width: 1000px\) 58vw, 100vw"\/><source type="image\/webp" srcSet="\/h-400\.webp 400w, \/h-798\.webp 798w" sizes="\(min-width: 1000px\) 58vw, 100vw"\/><img src="\/h-798\.webp" alt="Two football players" width="798" height="813" fetchPriority="high" decoding="async"\/><\/picture>/);
  assert.match(html, /<link rel="preload" as="image" type="image\/avif" imageSrcSet="\/h-400\.avif 400w, \/h-798\.avif 798w" imageSizes="\(min-width: 1000px\) 58vw, 100vw" fetchPriority="high"\/>/);
});

test("the card: a flat section named by its h1, the description under it", () => {
  const html = renderToStaticMarkup(h(AuthCard, { title: "Activate your account", description: "We will email you a code." }, h("form", null)));
  assert.match(html, /^<section class="auth-card" aria-labelledby="auth-title"><h1 id="auth-title" class="auth-card__title">Activate your account<\/h1><p class="auth-card__description">We will email you a code\.<\/p><form>/);
});

test("a notice is announced by its tone: an error at once (alert, with a warning icon), info and success politely (status), each with its optional title", () => {
  const error = renderToStaticMarkup(h(AuthNotice, { tone: "error", title: "Couldn’t sign you in" }, "Check your email and password and try again."));
  assert.match(error, /^<div class="auth-notice auth-notice--error" role="alert"><svg[^>]*aria-hidden="true"/);
  assert.match(error, /<p class="auth-notice__title">Couldn’t sign you in<\/p><p class="auth-notice__body">Check your email and password and try again\.<\/p>/);
  for (const tone of ["info", "success"] as const) {
    const html = renderToStaticMarkup(h(AuthNotice, { tone }, "Sign-in link sent."));
    assert.match(html, new RegExp(`^<div class="auth-notice auth-notice--${tone}" role="status"><div class="auth-notice__text"><p class="auth-notice__body">Sign-in link sent\\.</p></div></div>$`));
  }
});

test("the primary action submits, with a trailing arrow (wide and narrow shells each get their own); the secondary is a plain button with a leading icon", () => {
  const primary = renderToStaticMarkup(h(AuthAction, { variant: "primary" }, "Sign in"));
  assert.match(primary, /^<button type="submit" class="auth-action auth-action--primary"><span class="auth-action__label">Sign in<\/span><svg/);
  assert.ok(primary.indexOf("auth-action__label") < primary.indexOf("auth-action__icon"), "label first, arrow after");
  const own = renderToStaticMarkup(h(AuthAction, { variant: "primary", icon: "check" }, "Verify"));
  assert.doesNotMatch(own, /icon--wide|icon--narrow/, "an icon you give replaces the arrow");
  const secondary = renderToStaticMarkup(h(AuthAction, { variant: "secondary", icon: "mail" }, "Send me a new link"));
  assert.match(secondary, /^<button type="button" class="auth-action auth-action--secondary"><svg[^>]*class="auth-action__icon"[^>]*>.*<\/svg><span class="auth-action__label">Send me a new link<\/span><\/button>$/);
});

test("a loading action is off (aria-disabled, so it keeps the focus) and aria-busy; an idle one is neither", () => {
  assert.match(renderToStaticMarkup(h(AuthAction, { variant: "primary", loading: true }, "Signing in…")), /<button type="submit" class="auth-action auth-action--primary" aria-disabled="true" aria-busy="true">/);
  assert.match(renderToStaticMarkup(h(AuthAction, { variant: "primary", loading: true, disabled: true }, "Signing in…")), /class="auth-action auth-action--primary" aria-disabled="true" aria-busy="true">/, "loading wins over disabled");
  assert.match(renderToStaticMarkup(h(AuthAction, { variant: "secondary", disabled: true }, "Send me a new link")), /class="auth-action auth-action--secondary" disabled="">/, "an action that only waits for another is disabled as before");
  assert.doesNotMatch(renderToStaticMarkup(h(AuthAction, { variant: "primary" }, "Sign in")), /disabled|aria-busy/);
});

test("the field row pairs a label with its link; the divider says Or; the links row holds its children", () => {
  assert.match(renderToStaticMarkup(h(AuthFieldRow, { label: "Password", htmlFor: "pw", aside: h("a", { href: "/reset-password" }, "Forgot password?") })), /^<div class="wizard-field__head auth-field-row"><label for="pw">Password<\/label><a href="\/reset-password">Forgot password\?<\/a><\/div>$/);
  assert.match(renderToStaticMarkup(h(AuthDivider)), /^<div class="auth-divider"><span class="auth-divider__label">Or<\/span><\/div>$/);
  assert.match(renderToStaticMarkup(h(AuthFormLinks, null, h("a", { href: "/login" }, "Sign in"))), /^<div class="auth-form-links"><a href="\/login">Sign in<\/a><\/div>$/);
});

test("one shell for every width: a container query at 1000px, a 240px photo band and 48px controls when stacked, a 7/5 split and 44px controls from 1000px", () => {
  assert.match(css, /\.auth-shell\{container:auth-shell\/inline-size;/, "the shell is the container");
  assert.match(css, /\.auth-shell__media\{[^}]*height:240px/);
  assert.match(css, /\.auth-shell__grid\{--auth-control-h:48px;/);
  assert.match(css, /\.auth-statement\{display:none\}/, "no statement when stacked");
  const split = /@container auth-shell \(min-width:1000px\)\{([\s\S]*?)\n\}\n/.exec(css)?.[1] ?? "";
  assert.match(split, /\.auth-shell__grid\{--auth-control-h:44px;[^}]*grid-template-columns:repeat\(12,minmax\(0,1fr\)\)/);
  assert.match(split, /\.auth-shell__media,\.auth-statement\{grid-column:1\/span 7;grid-row:1\/-1/, "7 of 12 for the photo and the statement over it");
  assert.match(split, /\.auth-shell__brand,\.auth-shell__main,\.auth-shell__footer\{grid-column:8\/-1/, "5 of 12 for brand, card and footer");
  assert.match(split, /\.auth-statement\{display:flex;/);
  assert.match(split, /\.auth-shell__grain\{display:none\}/, "the grain is for the stacked design");
  assert.doesNotMatch(css, /@media\s*\(\s*(min|max)-width/, "no window breakpoint: the container decides");
  assert.match(css, /@media \(pointer:coarse\)\{\.auth-shell__grid\{--auth-control-h:48px\}\}/, "a finger gets 48px in the split too");
  assert.ok(css.indexOf("@media (pointer:coarse)") > css.indexOf("@container auth-shell"), "and it wins by coming last");
});

test("the controls take their height from one token and are never under 44px; the show button is at least 44px square", () => {
  assert.match(css, /\.wizard-field input:not\(\[type=checkbox\]\)\{min-height:var\(--auth-control-h\)/);
  assert.match(css, /\.auth-action\{[^}]*min-height:var\(--auth-control-h\)/);
  assert.match(css, /\.auth-password-toggle\.btn[^{]*\{[^}]*width:var\(--auth-control-h\);height:var\(--auth-control-h\);min-width:44px;min-height:44px/);
  for (const size of css.matchAll(/--auth-control-h:(\d+)px/g)) assert.ok(Number(size[1]) >= 44, `${size[0]} is a touch target`);
});

test("the main action is the onboarding's brushed-gold button, in the bundle the sign-in pages load, busy included; the quiet one is glass that presses", () => {
  const bundle = readFileSync(new URL("../src/styles/auth-bundle.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const scope = ":is(.ds-player-shell,.ds-player-menu,.ds-player-theme) ";
  const pair = (state: string) => `${scope}.auth-action--primary:is(:enabled,[aria-busy=true])${state},${scope}.btn-primary:not(:disabled,[aria-disabled=true])${state}{`;
  for (const [state, body] of [["", "position:relative"], ["::after", "content:\"\""], [":is(:active,.is-pressed)", "transform:translateY(1px)"]] as const) assert.ok(bundle.includes(pair(state) + body), `brushed${state}`);
  assert.ok(bundle.includes(`${scope}.auth-action--primary,${scope}.btn.btn-primary{text-transform:uppercase;letter-spacing:.06em;font-weight:800}`));
  assert.doesNotMatch(css, /\.auth-action--primary[^{]*:hover\{background/, "no flat hover over the brush");
  assert.match(css, /\.auth-action--secondary:not\(:disabled,\[aria-disabled=true\]\):active\{transform:translateY\(1px\)/);
});

test("the film grain goes under reduced motion and reduced transparency; every control and link shows a focus ring", () => {
  assert.match(css, /@media \(prefers-reduced-motion:reduce\),\(prefers-reduced-transparency:reduce\)\{\.auth-shell__grain\{display:none\}\}/);
  assert.match(css, /:is\(a,button,input,select,textarea,\[tabindex\]\):focus-visible\{outline:2px solid var\(--focus\);outline-offset:2px\}/);
  assert.doesNotMatch(css, /outline:\s*(none|0)\b/, "no rule removes the ring");
});

test("the stylesheet holds no colour value: the player tokens only (the grain is a picture, not a colour)", () => {
  const plain = css.replace(/url\("data:[^"]*"\)/g, "");
  assert.doesNotMatch(plain, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, "tokens, not hex or rgb()");
});
