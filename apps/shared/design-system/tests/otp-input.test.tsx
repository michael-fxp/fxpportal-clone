// OtpInput (issue #478): the six-box code input of /launch. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OtpInput, otpBackspace, otpChange, otpInsert } from "../src/components/otp-input";

const render = (value = "", props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(OtpInput, { value, onChange: () => undefined, label: "6-digit code", ...props }));

test("six boxes, each with inputMode numeric; the first carries autocomplete one-time-code and the others none", () => {
  const html = render();
  assert.equal(html.match(/<input /g)?.length, 6);
  assert.equal(html.match(/inputMode="numeric"/g)?.length, 6);
  assert.equal(html.match(/autoComplete="one-time-code"/g)?.length, 1);
  assert.ok(html.indexOf('autoComplete="one-time-code"') < html.indexOf('aria-label="Digit 2 of 6"'), "on the first box");
  assert.equal(html.match(/autoComplete="off"/g)?.length, 5);
  assert.match(html, /<fieldset class="ds-otp"><legend class="ds-otp__label">6-digit code<\/legend>/);
  for (let digit = 1; digit <= 6; digit++) assert.ok(html.includes(`aria-label="Digit ${digit} of 6"`));
});

test("the value shows one digit per box, and invalid marks the boxes", () => {
  const html = render("4071", { invalid: true });
  assert.deepEqual([...html.matchAll(/value="(\d?)"/g)].map(match => match[1]), ["4", "0", "7", "1", "", ""]);
  assert.match(html, /class="ds-otp ds-otp--invalid"/);
  assert.equal(html.match(/aria-invalid="true"/g)?.length, 6);
});

test("a paste of 6 digits fills every box, wherever it lands, and ignores spaces and dashes", () => {
  assert.deepEqual(otpInsert("", 0, "123456"), { value: "123456", focus: 5 });
  assert.deepEqual(otpInsert("98", 2, "123456"), { value: "123456", focus: 5 });
  assert.deepEqual(otpInsert("", 0, " 123-456 "), { value: "123456", focus: 5 });
  assert.deepEqual(otpInsert("", 0, "1234567"), { value: "123456", focus: 5 }, "only 6 digits are kept");
  assert.deepEqual(otpInsert("12", 2, "abc"), { value: "12", focus: 2 }, "no digits: nothing changes");
});

test("typing fills the next box and moves on; a short paste fills from the focused box", () => {
  assert.deepEqual(otpInsert("", 0, "7"), { value: "7", focus: 1 });
  assert.deepEqual(otpInsert("7", 1, "3"), { value: "73", focus: 2 });
  assert.deepEqual(otpInsert("73", 5, "1"), { value: "731", focus: 3 }, "a box past the next empty one types into the next empty one");
  assert.deepEqual(otpInsert("123", 1, "9"), { value: "193", focus: 2 }, "typing over a filled box replaces it");
  assert.deepEqual(otpInsert("12", 2, "345"), { value: "12345", focus: 5 });
  assert.deepEqual(otpInsert("12345", 5, "6"), { value: "123456", focus: 5 }, "the last box keeps the focus");
});

test("Backspace clears a filled box and stays; in an empty box it goes back to the previous box and clears it", () => {
  assert.deepEqual(otpBackspace("123", 3), { value: "12", focus: 2 }, "empty box: back to the previous one");
  assert.deepEqual(otpBackspace("123456", 5), { value: "12345", focus: 5 }, "filled box: cleared in place");
  assert.deepEqual(otpBackspace("123", 1), { value: "13", focus: 1 });
  assert.deepEqual(otpBackspace("", 0), { value: "", focus: 0 }, "nothing before the first box");
});

test("a change event: a new digit next to the old one replaces it, an autofilled code fills all, an empty box is a delete", () => {
  assert.deepEqual(otpChange("123", 1, "29"), { value: "193", focus: 2 });
  assert.deepEqual(otpChange("", 0, "654321"), { value: "654321", focus: 5 });
  assert.deepEqual(otpChange("123", 2, ""), { value: "12", focus: 2 });
});
