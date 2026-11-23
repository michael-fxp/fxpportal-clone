// Issue #171, owner review (22 Nov): the shared player identity and the mini pitch's position mapping.
// ds-allow-hardcode: the px values here are assertions on the stylesheet, not styles.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerIdentity, PositionPitch, pitchSpot, positionText } from "../src/components";

const css = readFileSync(new URL("../src/styles/player-shell.css", import.meta.url), "utf8");

test("landscape pitch, attacking left to right: GK at the left goal, defenders at the back, midfield in the middle, attackers near the right goal; left flank on top", () => {
  const x = (code: string) => pitchSpot(code)!.x;
  assert.equal(x("GK"), 3, "the keeper at the left goal");
  assert.ok(x("GK") < x("SW") && x("SW") < x("CB"), "keeper behind the sweeper, behind the back line");
  for (const code of ["CB", "LB", "RB"]) assert.ok(x(code) >= 6.5 && x(code) <= 8, `${code} in the back line`);
  for (const code of ["LWB", "RWB", "CDM"]) assert.ok(x(code) < x("CM") && x(code) > x("CB"), `${code} between defence and midfield`);
  for (const code of ["CM", "LM", "RM"]) assert.equal(x(code), 14, `${code} on the halfway line`);
  assert.ok(x("CAM") > x("CM") && x("CAM") < x("ST"), "CAM ahead of CM");
  for (const code of ["LW", "RW", "CF"]) assert.ok(x(code) > x("CAM") && x(code) < x("ST"), `${code} up front`);
  assert.equal(x("ST"), 23, "the striker nearest the right goal");
  const y = (code: string) => pitchSpot(code)!.y;
  for (const [left, right] of [["LB", "RB"], ["LWB", "RWB"], ["LM", "RM"], ["LW", "RW"]]) assert.ok(y(left) < 10 && y(right) > 10, `${left} top flank, ${right} bottom flank`);
  for (const code of ["GK", "SW", "CB", "CDM", "CM", "CAM", "CF", "ST"]) assert.equal(y(code), 10, `${code} central`);
  for (const code of ["GK", "SW", "CB", "LB", "RB", "LWB", "RWB", "CDM", "CM", "LM", "RM", "CAM", "LW", "RW", "CF", "ST"]) {
    const spot = pitchSpot(code)!;
    assert.ok(spot.x >= 2.5 && spot.x <= 25.5 && spot.y >= 2.5 && spot.y <= 17.5, `${code} dot inside the pitch`);
  }
});

test("full names, spellings, case and aliases map to the same code; unknown text does not", () => {
  const cases: [string, string][] = [
    ["Goalkeeper", "GK"], ["goalkeeper", "GK"], ["Centre Back", "CB"], ["Center Back", "CB"], ["centre-back", "CB"], ["Left Back", "LB"], ["Right Back", "RB"],
    ["Left Wing Back", "LWB"], ["Right Wing Back", "RWB"], ["Sweeper", "SW"], ["Defensive Midfielder", "CDM"], ["DM", "CDM"],
    ["Central Midfielder", "CM"], ["Centre Midfielder", "CM"], ["cm", "CM"], ["Left Midfielder", "LM"], ["Right Midfielder", "RM"],
    ["Attacking Midfielder", "CAM"], ["AM", "CAM"], ["Left Winger", "LW"], ["Right Wing", "RW"], ["Centre Forward", "CF"], ["Striker", "ST"], [" st ", "ST"],
  ];
  for (const [input, code] of cases) assert.equal(pitchSpot(input)?.code, code, input);
  assert.equal(pitchSpot({ code: "Sweeper", name: "Sweeper" })?.code, "SW", "GHL text kept as both code and name");
  assert.equal(pitchSpot("Libero"), undefined);
  assert.equal(pitchSpot(""), undefined);
  assert.equal(pitchSpot(undefined), undefined);
});

test("the label: \"CM · Central Midfielder\" for a known position, the text once for an unknown one", () => {
  assert.equal(positionText({ code: "CM", name: "Central Midfielder" }), "CM · Central Midfielder");
  assert.equal(positionText({ code: "Centre Back", name: "Centre Back" }), "CB · Centre Back");
  assert.equal(positionText({ code: "Libero", name: "Libero" }), "Libero");
});

test("the mini pitch: landscape 28x20, goals left and right, hidden from screen readers, a gold dot only for a known position", () => {
  const known = renderToStaticMarkup(h(PositionPitch, { position: "GK" }));
  assert.match(known, /^<svg class="ds-position-pitch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true" focusable="false" data-position="GK">/);
  assert.match(known, /<circle class="ds-position-pitch__dot" cx="3" cy="10" r="2.5"><\/circle><\/svg>$/);
  assert.match(known, /<rect x="0.5" y="5" width="4.5" height="10"><\/rect><rect x="23" y="5" width="4.5" height="10"><\/rect>/, "goal boxes on the left and right");
  assert.ok(!renderToStaticMarkup(h(PositionPitch, { position: "Libero" })).includes("ds-position-pitch__dot"));
});

test("the identity: an unknown position shows its label without the pitch; the name can be the page's h1; no position or flags shows no meta line", () => {
  const unknown = renderToStaticMarkup(h(PlayerIdentity, { name: "Alex", position: { code: "Libero", name: "Libero" } }));
  assert.match(unknown, /<span class="ds-player-id__position" title="Libero"><span class="ds-player-id__label"><span class="sr-only">Position: <\/span><span class="ds-player-id__code">Libero<\/span><\/span><\/span>/);
  assert.ok(!unknown.includes("ds-position-pitch"));
  assert.match(renderToStaticMarkup(h(PlayerIdentity, { name: "Alex", as: "h1" })), /<h1 class="ds-player-id__name">Alex<\/h1>/);
  assert.ok(!renderToStaticMarkup(h(PlayerIdentity, { name: "Alex" })).includes("ds-player-id__meta"));
});

test("the identity CSS: a squircle 64px avatar, the name on one line, a one-row compact layout that cannot overflow", () => {
  assert.match(css, /\.ds-player-id__avatar\{[^}]*width:64px;height:64px;overflow:hidden/);
  assert.match(css, /\.ds-squircle,\.ds-player-id__avatar[^{]*\{border-radius:30%\}/, "fallback: shared 30% radius");
  assert.match(css, /@supports \(corner-shape:squircle\)\{\.ds-squircle,\.ds-player-id__avatar[^{]*\{border-radius:50%;corner-shape:squircle\}\}/, "a superellipse where supported");
  assert.match(css, /\.ds-player-id__avatar>\*,\.ds-player-shell__logo>\*\{border-radius:inherit;corner-shape:inherit\}/, "the art inside follows the shape");
  assert.ok(!/ds-player-id__avatar[^{]*\{[^}]*border-radius:50%(?!;corner-shape)/.test(css), "no round avatar left");
  assert.match(css, /\.ds-player-id__name\{[^}]*white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/);
  assert.match(css, /\.ds-player-id__text\{[^}]*min-width:0\}/);
  assert.match(css, /\.ds-player-shell--compact \.ds-player-id__avatar\{width:40px;height:40px/);
  assert.match(css, /\.ds-player-shell--compact \.ds-player-id__meta\{display:flex;align-items:center;flex-wrap:nowrap;overflow:hidden/);
});
