import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AttentionButton } from "@fxp/design-system";
import type { ActionMenuEntry, ActionMenuItem } from "@fxp/design-system";
import { attentionQuery, playerMenuItems } from "../src/components/players-page";
import type { PlayerMenuHandlers } from "../src/components/players-page";
import { managerOptions, NO_MANAGER } from "../src/components/player-manager-picker";
import { parsePlayerQuery, playerQueryString } from "../src/lib/player-query";
import type { Player } from "../src/lib/players";

/* Issue #356: the Needs Attention button and the view it opens, the Manager picker's choices and the row menu's Set manager item. */
Object.assign(globalThis, { React });

test("Needs Attention: the count, 0 not red, null with no number, pressed while issues=critical is on", () => {
  const html = (count: number | null, pressed = false) => renderToStaticMarkup(React.createElement(AttentionButton, { count, pressed, onClick: () => undefined }));
  assert.match(html(4), /aria-pressed="false" aria-label="Needs Attention, 4 players">Needs Attention<span class="ds-tone-chip ds-tone-chip--danger ds-tone-chip--mono ds-attention-button__count">4</);
  assert.match(html(0), /ds-tone-chip--neutral[^"]*">0</);
  assert.doesNotMatch(html(null), /ds-tone-chip/);
  assert.match(html(4, true), /aria-pressed="true"/);
});

test("Needs Attention opens All with issues=critical and every other filter and the search cleared; sort, page size and view stay", () => {
  const from = parsePlayerQuery("tab=active&q=ana&region=EU&level=Low%20pro&pos=ST&manager=me&issues=any&sort=age&pageSize=50&page=3&view=cards");
  const next = attentionQuery(from);
  assert.equal(playerQueryString(next), "issues=critical&sort=age&pageSize=50&view=cards");
  assert.deepEqual([next.tab, next.issues, next.q, next.region, next.manager, next.page], ["all", "critical", "", "", "", 1]);
  assert.equal(playerQueryString(attentionQuery(parsePlayerQuery(""))), "issues=critical", "the default list: only the filter (tab=all is the default, left out)");
});

test("the Manager picker offers None first, then each manager by name", () => {
  assert.deepEqual(managerOptions([{ id: "a1", name: "Ana Admin" }, { id: "s1", name: "Sam Staff" }]), [{ value: NO_MANAGER, label: "None" }, { value: "a1", label: "Ana Admin" }, { value: "s1", label: "Sam Staff" }]);
});

test("the row menu has Set manager… for a player when the page offers it, never for a registration", () => {
  const calls: string[] = [];
  const handlers: PlayerMenuHandlers = { view: () => undefined, open: () => undefined, copy: () => undefined, workflow: () => undefined, setManager: player => calls.push(`manager ${player.id}`) };
  const player = { id: "c1", name: "Ada", window: "Single", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", age: null, preferredCountries: [], club: "", paymentPlan: "", status: "active" } as Player;
  const labels = (entries: ActionMenuEntry[]) => entries.map(entry => "label" in entry ? entry.label : "---");
  const entries = playerMenuItems(player, handlers);
  assert.deepEqual(labels(entries).slice(-5), ["Copy profile", "Set manager…", "---", "Mark complete", "Pause"]);
  (entries.find(entry => "label" in entry && entry.label === "Set manager…") as ActionMenuItem).onSelect();
  assert.deepEqual(calls, ["manager c1"]);
  assert.deepEqual(labels(playerMenuItems({ ...player, registration: { status: "funds_received", submittedAt: "t" } }, handlers)), ["View registration"]);
  assert.ok(!labels(playerMenuItems(player, { ...handlers, setManager: undefined })).includes("Set manager…"));
});
