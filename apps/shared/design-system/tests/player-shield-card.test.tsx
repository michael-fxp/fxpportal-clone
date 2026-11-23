// Issue #171: unit tests for the reusable PlayerShieldCard component and its stylesheet.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerShieldCard, shieldFlagCode } from "../src/components";

const css = readFileSync(new URL("../src/styles/player-shield-card.css", import.meta.url), "utf8");
const indexCss = readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8");

test("renders gold accent by default and silver accent when requested, with unique SVG ids per instance", () => {
  const gold = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex Player", country: "France", flag: "fr", position: "ST" }));
  assert.match(gold, /^<article class="ds-shield-card" data-accent="gold" aria-label="Alex Player, Striker, France">/);
  assert.match(gold, /<svg class="ds-shield-card__frame" viewBox="0 0 320 420" aria-hidden="true" focusable="false">/);
  assert.match(gold, /<strong class="ds-shield-card__name" title="Alex Player">Alex Player<\/strong>/);
  assert.match(gold, /<span class="ds-shield-card__divider" aria-hidden="true"><\/span>/);
  assert.match(gold, /<span class="ds-shield-card__country" title="France">France<\/span>/);

  const silver = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex Player", country: "France", flag: "fr", position: "CAM", accent: "silver" }));
  assert.match(silver, /^<article class="ds-shield-card" data-accent="silver" aria-label="Alex Player, Attacking Midfielder, France">/);

  const both = renderToStaticMarkup(h("div", null,
    h(PlayerShieldCard, { name: "A", accent: "gold" }),
    h(PlayerShieldCard, { name: "B", accent: "silver" }),
  ));
  const clipIds = [...both.matchAll(/<clipPath id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(clipIds.length, 2);
  assert.notEqual(clipIds[0], clipIds[1], "each card gets its own clipPath id");
});

test("falls back to the decorative silhouette SVG when no avatar is given; renders image URL or custom node when provided", () => {
  const fallback = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex Player" }));
  assert.match(fallback, /<svg class="ds-shield-card__silhouette" viewBox="0 0 180 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">/);
  assert.ok(!fallback.includes("ds-shield-card__avatar-img"));

  const emptyUrl = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex Player", avatar: "   " }));
  assert.match(emptyUrl, /ds-shield-card__silhouette/, "blank URL falls back to silhouette");

  const img = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex Player", avatar: "https://example.test/p.jpg" }));
  assert.match(img, /<img class="ds-shield-card__avatar-img" src="https:\/\/example\.test\/p\.jpg" alt="" aria-hidden="true"\/>/);
  assert.ok(!img.includes("ds-shield-card__silhouette"));

  const node = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex Player", avatar: h("span", { className: "custom-avatar" }, "AP") }));
  assert.match(node, /<span class="ds-shield-card__avatar-node" aria-hidden="true"><span class="custom-avatar">AP<\/span><\/span>/);
  assert.ok(!node.includes("ds-shield-card__silhouette"));
});

test("renders the abbreviated position over the mini pitch and announces the full position name to screen readers", () => {
  const striker = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", position: "ST" }));
  assert.match(striker, /<span class="ds-shield-card__pos-code" aria-hidden="true">ST<\/span>/);
  assert.match(striker, /<span class="sr-only">Position: Striker<\/span>/);
  assert.match(striker, /<svg class="ds-position-pitch ds-shield-card__pitch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" focusable="false" data-position="ST">.*?<circle class="ds-position-pitch__dot" cx="23" cy="10" r="2\.5"><\/circle><\/svg>/);

  const obj = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", position: { code: "CDM", name: "Defensive Midfielder" } }));
  assert.match(obj, /<span class="ds-shield-card__pos-code" aria-hidden="true">CDM<\/span>/);
  assert.match(obj, /<span class="sr-only">Position: Defensive Midfielder<\/span>/);
  assert.match(obj, /data-position="CDM"/);

  const overrideSpot = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", position: "CM", pitch: { code: "LW", x: 20.5, y: 4 } }));
  assert.match(overrideSpot, /cx="20\.5" cy="4"/);

  const customPitch = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", position: "CB", pitch: h("svg", { "data-custom": "pitch" }) }));
  assert.match(customPitch, /<span class="ds-shield-card__pitch ds-shield-card__pitch--custom" aria-hidden="true"><svg data-custom="pitch"><\/svg><\/span>/);
});

test("maps flag ISO and home-nation codes to flag-icons classes and supports custom flag nodes", () => {
  assert.equal(shieldFlagCode("FR", "France"), "fr");
  assert.equal(shieldFlagCode("gb", "England"), "gb-eng");
  assert.equal(shieldFlagCode("gb-sct", "Scotland"), "gb-sct");
  assert.equal(shieldFlagCode("US", "United States"), "us");
  assert.equal(shieldFlagCode("invalid", "Nowhere"), "");

  const fr = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", country: "France", flag: "FR" }));
  assert.match(fr, /<span class="ds-shield-card__flag fi fi-fr fis" role="img" aria-label="France" title="France"><\/span>/);

  const eng = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", country: "England", flag: "GB" }));
  assert.match(eng, /<span class="ds-shield-card__flag fi fi-gb-eng fis" role="img" aria-label="England" title="England"><\/span>/);

  const invalid = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", country: "Nowhere", flag: "XYZ" }));
  assert.ok(!invalid.includes("ds-shield-card__flag"), "invalid flag code renders no flag");

  const custom = renderToStaticMarkup(h(PlayerShieldCard, { name: "Alex", country: "Atlantis", flag: h("span", { className: "my-flag" }, "AT") }));
  assert.match(custom, /<span class="ds-shield-card__flag ds-shield-card__flag--custom" role="img" aria-label="Atlantis" title="Atlantis"><span class="my-flag">AT<\/span><\/span>/);
});

test("supports custom heading tag, marks long names for shrinking, and excludes reference badge/ball/kicker", () => {
  const longName = "Mackenzie London Parker Cummerata-Ruecker";
  const html = renderToStaticMarkup(h(PlayerShieldCard, { as: "h1", name: longName, country: "United Kingdom", flag: "gb", position: "CM", className: "extra" }));
  assert.match(html, /class="ds-shield-card extra"/);
  assert.match(html, /<h1 class="ds-shield-card__name" data-long="true" title="Mackenzie London Parker Cummerata-Ruecker">Mackenzie London Parker Cummerata-Ruecker<\/h1>/);
  assert.ok(!/DEX|soccer|kicking|hexagon/i.test(html));
  assert.match(indexCss, /@import "\.\/player-shield-card\.css";/);
  assert.match(css, /width:clamp\(240px,68vw,320px\)/);
  assert.match(css, /container-type:inline-size/);
  assert.match(css, /\.ds-shield-card__flag,\.ds-shield-card__flag\.fi\.fis\{[^}]*aspect-ratio:1;border-radius:50%/);
  assert.match(css, /\.ds-shield-card__name\{[^}]*font-family:var\(--font\)[^}]*white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/);
  assert.ok(!/Arial Narrow|Liberation Sans Narrow|font-stretch|--shield-font-display/.test(css), "no condensed display font");
});

test("top-right meta column aligns flag, position code and pitch to one base unit, one gap token and one shield inset", () => {
  assert.match(css, /--shield-meta-unit:clamp\(26px,11cqi,36px\);--shield-meta-gap:calc\(var\(--shield-meta-unit\) \* \.3\);--shield-meta-inset:5\.625cqi;/);
  assert.match(css, /\.ds-shield-card__meta\{[^}]*top:calc\(14\.375cqi \+ var\(--shield-meta-inset\)\);right:calc\(4\.375cqi \+ var\(--shield-meta-inset\)\);[^}]*align-items:center;gap:var\(--shield-meta-gap\);width:var\(--shield-meta-unit\)/);
  assert.match(css, /\.ds-shield-card__flag,\.ds-shield-card__flag\.fi\.fis\{[^}]*width:var\(--shield-meta-unit\);height:var\(--shield-meta-unit\);aspect-ratio:1;border-radius:50%/);
  assert.match(css, /\.ds-shield-card__position\{[^}]*align-items:center;gap:var\(--shield-meta-gap\);width:100%/);
  assert.match(css, /\.ds-shield-card__pos-code\{[^}]*width:100%;font-family:var\(--font\);font-size:calc\(var\(--shield-meta-unit\) \* \.625\);font-weight:700;line-height:1/);
  assert.match(css, /\.ds-shield-card__pitch\{[^}]*width:var\(--shield-meta-unit\);height:auto;/);
});
