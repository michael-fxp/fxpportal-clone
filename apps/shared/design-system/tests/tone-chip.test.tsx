// ds-allow-hardcode:start. The ink colours below are the themes' --ink values, used to check contrast; the test reads every other colour from tone-chip.css.
// Issue #356: the chip tone set (WCAG AA in light, dark and the player theme), the Issues chip and its list, the Needs Attention button, and the pill tab and table styles.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AttentionButton, IssuesChip, IssuesList, ToneChip } from "../src/components/tone-chip";
import type { IssueItem } from "../src/components/tone-chip";
import * as ds from "../src/components";

const css = readFileSync(new URL("../src/styles/tone-chip.css", import.meta.url), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(`${selector}{`);
  assert.ok(start >= 0, `${selector} block`);
  const body = css.slice(start + selector.length + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):(#[0-9a-f]{6});/gi)].map(match => [match[1], match[2]]));
};
const THEMES = { light: block(":root"), dark: block(":root[data-theme=dark]"), player: block(".ds-player-shell,.ds-player-menu,.ds-player-theme") };
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const TONES = ["neutral", "info", "warning", "danger", "success", "gold"];

test("every chip tone's text reaches WCAG AA (4.5:1) on its fill, in light, dark and the player theme", () => {
  for (const [theme, tokens] of Object.entries(THEMES)) {
    for (const tone of TONES) {
      const fg = tokens[`chip-${tone}-fg`], bg = tokens[`chip-${tone}-bg`];
      assert.ok(fg && bg && tokens[`chip-${tone}-line`], `${theme} ${tone}: fill, text and edge are tokens`);
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= 4.5, `${theme} ${tone}: ${ratio.toFixed(2)}:1`);
    }
  }
});

test("the muted text of a tab that is not chosen reaches 4.5:1 on the tab strip, and the chosen tab's ink on its fill", () => {
  const inks = { light: "#17191c", dark: "#f5f5f5", player: "#f3eee5" } as const;
  for (const [theme, tokens] of Object.entries(THEMES)) {
    assert.ok(contrast(tokens["tab-muted"], tokens["tabs-bg"]) >= 4.5, `${theme} muted tab text`);
    assert.ok(contrast(inks[theme as keyof typeof inks], tokens["tab-current"]) >= 4.5, `${theme} chosen tab`);
  }
});

test("pill tabs are fully round and at least 44px high; the chosen one a surface fill with a hairline; record tables are compact with uppercase headers and a token hover", () => {
  assert.match(css, /\.tabs:not\(\.tabs--underline\):not\(\.tabs--folder\) \.tab\{[^}]*min-height:44px[^}]*border:1px solid transparent;border-radius:999px[^}]*color:var\(--tab-muted\)/);
  assert.match(css, /\.tabs:not\(\.tabs--underline\):not\(\.tabs--folder\) \.tab\[aria-selected=true\]\{background:var\(--tab-current\);border-color:var\(--line\)/);
  assert.match(css, /\.ds-record-table th,\.ds-record-table td,\.fxp-table th,\.fxp-table td\{padding:10px\}/);
  assert.match(css, /\.ds-record-table th\{[^}]*text-transform:uppercase/);
  assert.match(css, /\.ds-record-table tbody tr:hover td[^{]*\{background:var\(--surface-subtle\)\}/);
  assert.match(css, /\.ds-tone-chip--mono\{font-family:var\(--font-mono\);font-variant-numeric:tabular-nums/);
  assert.match(css, /\.ds-position-chip\{[^}]*font-family:var\(--font-mono\)/);
  assert.match(readFileSync(new URL("../src/styles/index.css", import.meta.url), "utf8"), /@import "\.\/tone-chip\.css";\s*@import "\.\/player-theme\.css";\s*$/, "after the older table and tab rules (so it wins over them), before the player theme (which stays last)");
});

test("ToneChip: one class per tone, mono on request; the package exports the chip, the Issues pieces and the popover", () => {
  assert.equal(renderToStaticMarkup(createElement(ToneChip, { tone: "info", mono: true }, "40 EU")), '<span class="ds-tone-chip ds-tone-chip--info ds-tone-chip--mono">40 EU</span>');
  assert.equal(renderToStaticMarkup(createElement(ToneChip, null, "None")), '<span class="ds-tone-chip ds-tone-chip--neutral">None</span>');
  for (const name of ["ToneChip", "IssuesChip", "IssuesList", "AttentionButton", "Popover", "PopoverTrigger", "PopoverContent"]) assert.equal(typeof (ds as Record<string, unknown>)[name], "function", name);
});

const gap: IssueItem = { code: "dob_missing", label: "Date of birth missing", href: "/players/c1?edit=1" };
const crit: IssueItem = { code: "video_broken", label: "Video broken", href: "/players/c1?tab=video", critical: true };

test("IssuesChip: a dash with no items, an amber count for gaps only, a red 'N critical' with any critical item; a button named for the player", () => {
  assert.equal(renderToStaticMarkup(createElement(IssuesChip, { items: [], name: "Ada" })), '<span class="muted">\u2014</span>');
  const gaps = renderToStaticMarkup(createElement(IssuesChip, { items: [gap, { ...gap, code: "level_missing" }], name: "Ada" }));
  assert.match(gaps, /<button type="button" class="ds-issues-chip ds-tone-chip ds-tone-chip--mono ds-tone-chip--warning" aria-label="Issues for Ada: 2 issues"[^>]*aria-haspopup="dialog" aria-expanded="false"[^>]*>2<\/button>/);
  const critical = renderToStaticMarkup(createElement(IssuesChip, { items: [gap, crit], name: "Ada" }));
  assert.match(critical, /ds-tone-chip--danger" aria-label="Issues for Ada: 1 critical issue, 1 more"[^>]*>1 critical<\/button>/);
});

test("IssuesList: critical first, each with its tag and a link to the fix; a custom link renderer is used", () => {
  const html = renderToStaticMarkup(createElement(IssuesList, { items: [gap, crit] }));
  assert.ok(html.indexOf("Video broken") < html.indexOf("Date of birth missing"), "critical first");
  assert.match(html, /data-critical="true"><span class="ds-tone-chip ds-tone-chip--danger ds-tone-chip--mono">Critical<\/span><a href="\/players\/c1\?tab=video">Video broken<svg/);
  assert.match(html, /<span class="ds-tone-chip ds-tone-chip--warning ds-tone-chip--mono">Gap<\/span><a href="\/players\/c1\?edit=1">Date of birth missing/);
  const custom = renderToStaticMarkup(createElement(IssuesList, { items: [gap], renderLink: (item, children) => createElement("a", { href: item.href, "data-next": "1" }, children) }));
  assert.match(custom, /data-next="1"/);
});

test("AttentionButton: the count in a red mono chip, 0 neutral, null with no number; pressed while its filter is on", () => {
  const html = (count: number | null, pressed = false) => renderToStaticMarkup(createElement(AttentionButton, { count, pressed, onClick: () => undefined }));
  assert.match(html(21), /aria-pressed="false" aria-label="Needs Attention, 21 players">Needs Attention<span class="ds-tone-chip ds-tone-chip--danger ds-tone-chip--mono ds-attention-button__count">21<\/span>/);
  assert.match(html(0), /ds-tone-chip--neutral ds-tone-chip--mono ds-attention-button__count">0</);
  assert.doesNotMatch(html(0), /--danger/);
  assert.doesNotMatch(html(null), /ds-tone-chip|aria-label/);
  assert.match(html(null, true), /aria-pressed="true"/);
});
// ds-allow-hardcode:end
