import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Button, buttonClass, ignorePress, type ButtonVariant } from "../src/components/button";

const render = (props: Parameters<typeof Button>[0]) => renderToStaticMarkup(createElement(Button, props));
const css = readFileSync(new URL("../src/styles/button.css", import.meta.url), "utf8");
const allCss = ["onboarding", "admin", "auth", "public", "theme", "detail", "item", "widgets", "app", "controls", "review"].map(name => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), "utf8")).join("\n");

test("each of the four variants has its own class and the default is primary", () => {
  const expected: Record<ButtonVariant, string> = { primary: "btn-primary", secondary: "btn-secondary", destructive: "btn-destructive", clear: "btn-clear" };
  for (const [variant, name] of Object.entries(expected)) {
    assert.ok(render({ variant: variant as ButtonVariant, children: "Go" }).startsWith(`<button class="btn ${name}"`), variant);
  }
  assert.equal(render({ children: "Go" }), '<button class="btn btn-primary">Go</button>');
});

test("the icon renders before the text as a decorative svg, sized to the button", () => {
  const html = render({ icon: "check", variant: "secondary", children: "Publish now" });
  assert.match(html, /^<button class="btn btn-secondary"><svg[^>]*aria-hidden="true"[^>]*>.*<\/svg>Publish now<\/button>$/);
  assert.match(html, /width="16"/);
  assert.match(render({ icon: "check", size: "small", children: "Go" }), /width="14"/);
  assert.match(render({ icon: "check", size: "large", children: "Go" }), /width="18"/);
});

test("loading turns the button off with aria-disabled (it keeps the focus), marks it busy and replaces the icon and the text", () => {
  const html = render({ icon: "check", loading: true, children: "Save" });
  assert.equal(html, '<button class="btn btn-primary" aria-disabled="true" aria-busy="true">Loading…</button>');
  assert.equal(render({ loading: true, disabled: true, children: "Save" }), html, "working wins over disabled: never the native attribute");
});

test("busy is the same off state with the button's own words (issue #898)", () => {
  assert.equal(render({ busy: true, children: "Sending…" }), '<button class="btn btn-primary" aria-disabled="true" aria-busy="true">Sending…</button>');
  assert.equal(render({ disabled: true, children: "Send" }), '<button class="btn btn-primary" disabled="">Send</button>', "a button that is only disabled is unchanged");
});

test("a working button ignores a press and stops its form's submit; a resting one passes the press on", () => {
  let prevented = 0;
  ignorePress({ preventDefault: () => { prevented += 1; } } as never);
  assert.equal(prevented, 1, "the press is stopped, and with it the submit of the button's form");
  const source = readFileSync(new URL("../src/components/button.tsx", import.meta.url), "utf8");
  assert.match(source, /onClick=\{working \? ignorePress : onClick\}/, "the button's own handler is not called while it works");
  assert.match(css, /\.btn:disabled,\.btn\[aria-disabled=true\]\{background:var\(--btn-disabled-bg\)/, "aria-disabled has the disabled look");
  const auth = readFileSync(new URL("../src/styles/auth.css", import.meta.url), "utf8");
  assert.match(auth, /\.auth-action:disabled,\.auth-action\[aria-disabled=true\]\{cursor:not-allowed;opacity:\.6\}/);
  assert.match(auth, /\.auth-action\[aria-busy=true\]:is\(:disabled,\[aria-disabled=true\]\)\{cursor:progress;opacity:\.75\}/);
});

test("sizes and extra classes are kept; no type is set, so it still submits its form by default", () => {
  assert.equal(render({ size: "small", className: "extra", children: "Go" }), '<button class="btn btn-primary btn-sm extra">Go</button>');
  assert.equal(render({ size: "large", children: "Go" }), '<button class="btn btn-primary btn-lg">Go</button>');
  assert.doesNotMatch(render({ children: "Go" }), /type=/);
  assert.match(render({ type: "button", children: "Go" }), /type="button"/);
});

test("buttonClass gives a link the same classes as the Button", () => {
  assert.equal(buttonClass(), "btn btn-primary");
  assert.equal(buttonClass({ variant: "clear", size: "small", className: "x" }), "btn btn-clear btn-sm x");
});

test("the shared layout is an 8px rounded rectangle, and only the stylesheet for buttons sets it", () => {
  const base = /(?:^|\n)\.btn\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(base, /border-radius:8px/);
  assert.match(base, /min-height:38px/);
  assert.match(base, /gap:8px/);
  assert.match(base, /font-size:14px/);
  assert.match(base, /font-weight:600/);
  assert.doesNotMatch(allCss, /\.btn-(outline|text|danger)\b/, "the old class names are gone");
  assert.doesNotMatch(allCss, /\.btn[^{}]*\{[^}]*border-radius:(11|99)px/, "no pill or 11px override is left");
  assert.doesNotMatch(allCss, /\.(form-actions|wizard-actions|welcome-dialog-footer) \.btn\{[^}]*(min-height|font-size:13px)/, "no form footer changes the height or the text size");
});

test("a disabled button never takes a hover color: the disabled rule comes after every variant", () => {
  const disabled = css.indexOf(".btn:disabled");
  for (const name of [".btn-primary:hover", ".btn-secondary:hover", ".btn-destructive:hover", ".btn-clear:hover"]) {
    const at = css.indexOf(name);
    assert.ok(at > 0 && at < disabled, name);
  }
});
