import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * The signed-out screens as one shell: the structure every screen shares, and for each form what an answer looks like (its notice text, its role, and that it sits directly after the action
 * that asked) and how a field error is tied to its field. Driven in happy-dom with fetch stubbed; the pixels are the visual spec (e2e/05-auth-visual.spec.ts).
 */
const window = new Window({ url: "https://portal.test/login" });
const assigned: string[] = [];
let answer: (path: string, body: Record<string, unknown>) => Response | Promise<Response> = () => Response.json({});
const requests: { path: string; body: Record<string, unknown> }[] = [];
Object.assign(globalThis, {
  React, window, document: window.document, FormData: window.FormData, HTMLElement: window.HTMLElement, Event: window.Event, IS_REACT_ACT_ENVIRONMENT: true,
  location: { origin: "https://portal.test", search: "", assign: (url: string) => { assigned.push(url); } },
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
  fetch: async (path: string, init: { body: string }) => { const body = JSON.parse(init.body) as Record<string, unknown>; requests.push({ path, body }); return answer(path, body); },
});
// React decides at load whether the browser has `input` events: the document must exist, with `oninput`, before react-dom is imported (so typing reaches onChange).
Object.assign(window.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { AuthCard } = await import("@fxp/design-system");
const { PortalAuthLayout } = await import("../src/components/portal-auth-layout");
const { LoginForm } = await import("../src/components/login-form");
const { ResetPasswordForm } = await import("../src/components/reset-password-form");
const { ChangePasswordForm } = await import("../src/components/change-password-form");
const { NewLinkForm } = await import("../src/components/new-link-form");
const { LaunchFlow } = await import("../src/components/launch-flow");

const OFFLINE = "You are offline. Check your connection and try again.";
const h = React.createElement;
const refuse = (status: number, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error: "no" }), { status, headers: { "content-type": "application/json", ...headers } });

async function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  const $ = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
  const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(candidate => candidate.textContent?.trim() === name)!;
  const fill = async (selector: string, value: string) => act(async () => {
    const input = $<HTMLInputElement>(selector);
    // A controlled input only hears the native setter and an input event.
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  });
  const submit = async () => act(async () => { container.querySelector("form")!.requestSubmit(); await new Promise(resolve => setTimeout(resolve, 0)); });
  const press = async (target: HTMLElement) => act(async () => { target.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
  const settle = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  return { container, $, button, fill, submit, press, settle, text: () => container.textContent ?? "", unmount: () => act(async () => root.unmount()) };
}
/** The notice (alert or status) that directly follows `action`, or null. */
const noticeAfter = (action: Element) => { const next = action.nextElementSibling; return next?.matches("[role=alert],[role=status]") ? next : null; };
const describedBy = (input: Element) => input.getAttribute("aria-describedby")?.split(" ").map(id => document.getElementById(id)).filter(Boolean) ?? [];

test.beforeEach(() => { requests.length = 0; assigned.length = 0; answer = () => Response.json({}); });

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- structure

test("every screen is one shell: brand, photo, the card as the main landmark, statement, footer, and exactly one h1 (the card's title)", () => {
  for (const [page, title] of [["Sign in", "Sign in"], ["Forgot password", "Forgot password?"], ["Set new password", "Set a new password"], ["Set your password", "Marcus, welcome to FUTXPERFORM"], ["Set password", "Set your password"], ["Activate your account", "Activate your account"]]) {
    const html = renderToStaticMarkup(h(PortalAuthLayout, { page }, h(AuthCard, { title }, h("p", null, "form"))));
    assert.match(html, /<div class="auth-shell ds-player-theme" data-theme="dark">/, page);
    for (const slot of ["auth-shell__brand", "auth-shell__media", "auth-shell__main", "auth-statement", "auth-shell__footer"]) assert.ok(html.includes(`class="${slot}"`), `${page}: ${slot}`);
    assert.equal(html.match(/<h1[ >]/g)?.length, 1, `${page}: one h1`);
    assert.ok(html.includes(`<h1 id="auth-title" class="auth-card__title">${title}</h1>`), `${page}: the card title is the h1`);
    assert.ok(html.includes(`<main class="auth-shell__main" aria-label="${page}">`), `${page}: the page is named for screen readers`);
    assert.match(html, /<a class="auth-brand" href="\/login">.*?<span>FUTXPERFORM<\/span><\/a>/, "the brand names its link");
    assert.match(html, /<h2 class="auth-statement__title">Your pathway starts here\.<\/h2><p class="auth-statement__description">Onboarding, your CV, highlight videos and club opportunities, all in one place\.<\/p>/);
    for (const text of ["Match Reels", "Edited for scouts", "Club Opportunities", "Researched openings", "Team Support", "1-on-1 guidance"]) assert.ok(html.includes(text), text);
    assert.match(html, new RegExp(`<footer class="auth-shell__footer"><a href="/privacy">Privacy Policy</a><span>© ${new Date().getFullYear()} FUTXPERFORM\\. All rights reserved\\.</span></footer>`));
  }
});

test("every page of the shell says whether it is behind a session: only /change-password is, so only it keeps the portal's own Geist (#735)", () => {
  const dir = new URL("../src/app/(auth)/", import.meta.url);
  const pages = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith("page.tsx")).map(file => [file, readFileSync(new URL(file, dir), "utf8")] as const).filter(([, source]) => source.includes("<PortalAuthLayout "));
  assert.deepEqual(pages.map(([file, source]) => `${file}${/<PortalAuthLayout [^>]*\bsignedIn\b/.test(source) ? " signed in" : ""}`).sort(),
    ["accept-invite/page.tsx", "change-password/page.tsx signed in", "launch/page.tsx", "login/page.tsx", "reset-password/link/page.tsx", "reset-password/page.tsx"]);
  const shell = (signedIn?: boolean) => /<div class="(auth-shell [^"]*)"/.exec(renderToStaticMarkup(h(PortalAuthLayout, { page: "Set password", signedIn }, null)))?.[1];
  assert.deepEqual([shell(), shell(true)], ["auth-shell ds-player-theme", "auth-shell ds-player-theme auth-shell--signed-in"]);
});

test("the hero loads first and costs no layout shift: AVIF then WebP at 480, 768 and 1024 px, its own width and height, preloaded", () => {
  const html = renderToStaticMarkup(h(PortalAuthLayout, { page: "Sign in" }, null));
  assert.match(html, /<link rel="preload" as="image" type="image\/avif" imageSrcSet="\/auth-hero-480\.83cb2116\.avif 480w, \/auth-hero-768\.7d4d058c\.avif 768w, \/auth-hero-1024\.304b7f0f\.avif 1024w" imageSizes="\(min-width: 1000px\) 59vw, 100vw" fetchPriority="high"\/>/);
  assert.match(html, /<source type="image\/webp" srcSet="\/auth-hero-480\.79353aec\.webp 480w, \/auth-hero-768\.702e95eb\.webp 768w, \/auth-hero-1024\.62d8d388\.webp 1024w"/);
  assert.match(html, /<img src="\/auth-hero-1024\.62d8d388\.webp" alt="A football player running with the ball beside the FUTXPERFORM pathway: player positioning, direct introductions, trials and opportunities, review and recalibrate" width="1024" height="1024" fetchPriority="high" decoding="async"\/>/);
  assert.ok(!html.includes("login-player"));
});

test("the wall of signed players sits behind the shell: hidden from screen readers, a CSS background (AVIF, WebP behind it), never preloaded", () => {
  const html = renderToStaticMarkup(h(PortalAuthLayout, { page: "Sign in" }, null));
  assert.ok(html.includes('<div class="auth-shell ds-player-theme" data-theme="dark"><div class="auth-shell__wall" aria-hidden="true" style="--auth-wall-avif:url(&quot;/auth-hero-wall-1800.670a0d8a.avif&quot;);--auth-wall-webp:url(&quot;/auth-hero-wall-1800.4eaef25e.webp&quot;)"></div>'), html.slice(0, 400));
  assert.ok(!/<link[^>]*auth-hero-wall/.test(html), "the wall is never preloaded");
});

test("the fields have names a screen reader reads: labelled inputs, the show button, the forgot link in the label's row", async () => {
  const login = await mount(h(LoginForm));
  assert.equal(login.$("input[name=email]").id !== "", true);
  assert.equal(document.querySelector(`label[for="${login.$("input[name=email]").id}"]`)?.textContent, "Email address");
  const password = login.$<HTMLInputElement>("input[name=password]");
  assert.equal(document.querySelector(`label[for="${password.id}"]`)?.textContent, "Password");
  assert.equal(login.$("button[aria-label='Show password']").getAttribute("aria-pressed"), "false");
  assert.equal(login.$(".auth-field-row a").textContent, "Forgot password?");
  assert.equal(login.$(".auth-field-row a").getAttribute("href"), "/reset-password");
  assert.equal(login.$("form").getAttribute("aria-labelledby"), "auth-title");
  await login.unmount();
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- sign in

test("sign in: an empty form says what is missing, on the field, tied to it (aria-invalid, aria-describedby) and announced", async () => {
  const form = await mount(h(LoginForm));
  await form.submit();
  const email = form.$("input[name=email]"), password = form.$("input[name=password]");
  assert.equal(requests.length, 0, "nothing is sent");
  for (const [input, text] of [[email, "Enter your email."], [password, "Enter your password."]] as const) {
    assert.equal(input.getAttribute("aria-invalid"), "true");
    const [error] = describedBy(input);
    assert.equal(error?.textContent, text);
    assert.equal(error?.getAttribute("role"), "alert");
    assert.ok(error!.classList.contains("field-error"));
  }
  await form.unmount();
});

test("sign in: a refusal is an alert directly under Sign in, in the form's words; the busy action says so and frees the form after", async () => {
  let release: (response: Response) => void = () => undefined;
  answer = () => new Promise<Response>(resolve => { release = resolve; });
  const form = await mount(h(LoginForm));
  await form.fill("input[name=email]", "player@example.test"); await form.fill("input[name=password]", "wrong-password");
  await form.submit();
  const action = form.button("Signing in…");
  assert.equal(action.getAttribute("aria-busy"), "true");
  // Issue #898: a working action is off with aria-disabled, so it keeps the keyboard focus.
  assert.equal(action.getAttribute("aria-disabled"), "true");
  assert.equal(form.button("Send me a new link").disabled, true, "the other action waits");
  assert.ok(form.$<HTMLInputElement>("input[name=email]").disabled);
  await act(async () => { release(refuse(401)); await new Promise(resolve => setTimeout(resolve, 0)); });
  const signIn = form.button("Sign in"), notice = noticeAfter(signIn)!;
  assert.equal(notice.getAttribute("role"), "alert");
  assert.equal(notice.querySelector(".auth-notice__title")?.textContent, "Couldn’t sign you in");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "Check your email and password and try again.");
  assert.equal(signIn.getAttribute("aria-disabled"), null);
  assert.equal(signIn.disabled, false);
  await form.press(signIn);
  assert.equal(requests.length, 2, "a refused action can be pressed again");
  await act(async () => { release(refuse(401)); await new Promise(resolve => setTimeout(resolve, 0)); });
  await form.unmount();
});

test("sign in: too many attempts names the wait, and no connection says offline, each directly under Sign in", async () => {
  answer = () => refuse(429, { "retry-after": "900" });
  const form = await mount(h(LoginForm));
  await form.fill("input[name=email]", "player@example.test"); await form.fill("input[name=password]", "a-password");
  await form.submit();
  assert.equal(noticeAfter(form.button("Sign in"))?.querySelector(".auth-notice__body")?.textContent, "Too many attempts. Try again in 15 minutes.");
  assert.equal(noticeAfter(form.button("Sign in"))?.getAttribute("role"), "alert");
  answer = () => { throw new TypeError("Failed to fetch"); };
  await form.submit();
  assert.equal(noticeAfter(form.button("Sign in"))?.querySelector(".auth-notice__body")?.textContent, OFFLINE);
  const before = requests.length;
  Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
  try { await form.submit(); } finally { delete (globalThis as { navigator?: unknown }).navigator; }
  assert.equal(requests.length, before, "a browser that knows it is offline sends nothing");
  assert.equal(noticeAfter(form.button("Sign in"))?.querySelector(".auth-notice__body")?.textContent, OFFLINE);
  await form.unmount();
});

test("sign in: Enter then a press, before and after the screen redraws, sends one request", async () => {
  let release: (response: Response) => void = () => undefined;
  answer = () => new Promise<Response>(resolve => { release = resolve; });
  const form = await mount(h(LoginForm));
  await form.fill("input[name=email]", "player@example.test"); await form.fill("input[name=password]", "a-password");
  await act(async () => { form.$<HTMLFormElement>("form").requestSubmit(); form.$<HTMLFormElement>("form").requestSubmit(); });
  await form.press(form.button("Signing in…"));
  await form.press(form.button("Send me a new link"));
  assert.equal(requests.length, 1);
  await act(async () => { release(refuse(401)); await new Promise(resolve => setTimeout(resolve, 0)); });
  await form.unmount();
});

test("sign in: success stays busy and goes to the portal", async () => {
  answer = () => Response.json({ ok: true });
  const form = await mount(h(LoginForm));
  await form.fill("input[name=email]", "player@example.test"); await form.fill("input[name=password]", "a-password");
  await form.submit();
  assert.deepEqual(assigned, ["/"]);
  assert.equal(form.button("Signing in…").getAttribute("aria-disabled"), "true");
  assert.equal(requests[0]!.path, "/api/auth/sign-in/email");
  await form.press(form.button("Signing in…"));
  assert.equal(requests.length, 1, "leaving: a later press sends nothing");
  await form.unmount();
});

test("sign in: Send me a new link posts the Email field and answers directly under itself; an empty field is an error on Email", async () => {
  const form = await mount(h(LoginForm));
  await form.press(form.button("Send me a new link"));
  assert.equal(requests.length, 0);
  const email = form.$("input[name=email]");
  assert.equal(email.getAttribute("aria-invalid"), "true");
  assert.equal(describedBy(email)[0]?.textContent, "Enter your email first.");
  answer = () => Response.json({ status: true });
  await form.fill("input[name=email]", "nobody@example.test");
  await form.press(form.button("Send me a new link"));
  assert.deepEqual(requests.map(request => [request.path, request.body]), [["/api/auth/new-link", { email: "nobody@example.test" }]]);
  const notice = noticeAfter(form.button("Send me a new link"))!;
  assert.equal(notice.getAttribute("role"), "status");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "If that login exists, a new link is on its way.");
  assert.equal(noticeAfter(form.button("Sign in")), null, "nothing under Sign in");
  assert.equal(email.getAttribute("aria-invalid"), null, "the field error is gone");
  answer = () => refuse(429, { "retry-after": "900" });
  await form.press(form.button("Send me a new link"));
  assert.equal(noticeAfter(form.button("Send me a new link"))?.getAttribute("role"), "alert");
  assert.equal(noticeAfter(form.button("Send me a new link"))?.querySelector(".auth-notice__body")?.textContent, "Too many attempts. Try again in 15 minutes.");
  await form.unmount();
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- reset, invitation, change

test("forgot password: the answer is a polite status under Send reset link; an empty email is a field error", async () => {
  const form = await mount(h(ResetPasswordForm, { linkToken: null }));
  await form.submit();
  assert.equal(describedBy(form.$("input[name=email]"))[0]?.textContent, "Enter your email.");
  answer = () => Response.json({ status: true });
  await form.fill("input[name=email]", "player@example.test");
  await form.submit();
  const notice = noticeAfter(form.button("Send reset link"))!;
  assert.equal(notice.getAttribute("role"), "status");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "If that login exists, a reset link has been sent.");
  await form.unmount();
});

test("set new password: a short password and a mismatch are errors on their own fields; a refusal, the limit and no connection are alerts under the button", async () => {
  const form = await mount(h(ResetPasswordForm, { linkToken: "made-up" }));
  await form.fill("input[name=password]", "short"); await form.fill("input[name=confirmPassword]", "short");
  await form.submit();
  assert.equal(describedBy(form.$("input[name=password]"))[0]?.textContent, "Use a password of at least 8 characters.");
  await form.fill("input[name=password]", "long-enough-1"); await form.fill("input[name=confirmPassword]", "long-enough-2");
  await form.submit();
  assert.equal(form.$("input[name=password]").getAttribute("aria-invalid"), null);
  assert.equal(describedBy(form.$("input[name=confirmPassword]"))[0]?.textContent, "The passwords do not match.");
  assert.equal(requests.length, 0);
  await form.fill("input[name=confirmPassword]", "long-enough-1");
  for (const [response, role, body] of [[() => refuse(400), "alert", "We couldn’t complete that request. Use a current link and try again."], [() => refuse(429, { "retry-after": "900" }), "alert", "Too many attempts. Try again in 15 minutes."], [() => { throw new TypeError("offline"); }, "alert", OFFLINE]] as const) {
    answer = response;
    await form.submit();
    const notice = noticeAfter(form.button("Set new password"))!;
    assert.equal(notice.getAttribute("role"), role);
    assert.equal(notice.querySelector(".auth-notice__body")?.textContent, body);
  }
  await form.unmount();
});

test("the invitation: a used link answers Invalid or expired link under Set password and opens Send me a new link", async () => {
  answer = () => refuse(400);
  const form = await mount(h(ResetPasswordForm, { acceptInvite: true, linkToken: "made-up" }));
  await form.fill("input[name=password]", "long-enough-1"); await form.fill("input[name=confirmPassword]", "long-enough-1");
  await form.submit();
  const notice = noticeAfter(form.button("Set password"))!;
  assert.equal(notice.getAttribute("role"), "alert");
  assert.equal(notice.querySelector(".auth-notice__title")?.textContent, "Invalid or expired link");
  assert.ok(form.container.querySelector("form[aria-label='Send me a new link']"), "the new-link form follows");
  await form.unmount();
});

test("the expired-link screen: the notice, then Send me a new link, whose answer sits directly under it; an empty email is a field error", async () => {
  const form = await mount(h(ResetPasswordForm, { acceptInvite: true, linkToken: "made-up", invalidLink: true }));
  const first = form.container.firstElementChild!;
  assert.equal(first.getAttribute("role"), "alert");
  assert.equal(first.querySelector(".auth-notice__title")?.textContent, "Invalid or expired link");
  assert.equal(form.container.querySelectorAll("h1, input[type=password]").length, 0);
  await form.press(form.button("Send me a new link"));
  assert.equal(describedBy(form.$("input[name=newLinkEmail]"))[0]?.textContent, "Enter your email first.");
  answer = () => Response.json({ status: true });
  await form.fill("input[name=newLinkEmail]", "nobody@example.test");
  await form.submit();
  const notice = noticeAfter(form.button("Send me a new link"))!;
  assert.equal(notice.getAttribute("role"), "status");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "If that login exists, a new link is on its way.");
  await form.unmount();
});

test("the new-link form alone: a failed call is an alert, not the public answer", async () => {
  const form = await mount(h(NewLinkForm));
  await form.fill("input[name=newLinkEmail]", "nobody@example.test");
  answer = () => refuse(500);
  await form.submit();
  const notice = noticeAfter(form.button("Send me a new link"))!;
  assert.equal(notice.getAttribute("role"), "alert");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "We couldn’t send a new link. Try again.");
  await form.unmount();
});

test("the new-link form: two fast submits send one request, the button says so and is usable after", async () => {
  let release: (response: Response) => void = () => undefined;
  answer = () => new Promise<Response>(resolve => { release = resolve; });
  const form = await mount(h(NewLinkForm));
  await form.fill("input[name=newLinkEmail]", "nobody@example.test");
  await act(async () => { form.$<HTMLFormElement>("form").requestSubmit(); form.$<HTMLFormElement>("form").requestSubmit(); });
  const action = form.button("Sending…");
  assert.equal(action.getAttribute("aria-disabled"), "true");
  await form.press(action);
  assert.equal(requests.length, 1);
  await act(async () => { release(Response.json({ status: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
  assert.equal(form.button("Send me a new link").getAttribute("aria-disabled"), null);
  await form.unmount();
});

test("change password: field errors on the fields, a refusal as an alert under Save password, success goes home", async () => {
  const form = await mount(h(ChangePasswordForm));
  await form.fill("input[name=newPassword]", "short"); await form.fill("input[name=confirmPassword]", "short");
  await form.submit();
  assert.equal(describedBy(form.$("input[name=newPassword]"))[0]?.textContent, "Use a new password of at least 8 characters.");
  await form.fill("input[name=newPassword]", "long-enough-1"); await form.fill("input[name=confirmPassword]", "long-enough-2");
  await form.submit();
  assert.equal(describedBy(form.$("input[name=confirmPassword]"))[0]?.textContent, "The new passwords do not match.");
  await form.fill("input[name=confirmPassword]", "long-enough-1");
  answer = () => Response.json({ error: "Choose a password different from the default." }, { status: 400 });
  await form.submit();
  const notice = noticeAfter(form.button("Save password"))!;
  assert.equal(notice.getAttribute("role"), "alert");
  assert.equal(notice.querySelector(".auth-notice__title")?.textContent, "Password not saved");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "Choose a password different from the default.");
  answer = () => Response.json({ success: true });
  await form.submit();
  assert.deepEqual(assigned, ["/"]);
  const sent = requests.length, saving = form.button("Saving…");
  assert.equal(saving.getAttribute("aria-disabled"), "true", "off until the next page");
  await form.press(saving);
  assert.equal(requests.length, sent);
  await form.unmount();
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- /launch

test("launch: send code, a wrong code, a new code and a password, each answer under its own action", async () => {
  const form = await mount(h(LaunchFlow));
  await form.fill("input[name=email]", "player@example.test");
  answer = () => Response.json({ message: "If your email is on our list, we sent a 6-digit code.", cooldownSeconds: 60 });
  await form.submit();
  // The first code's notice sits under Verify, the step it opens.
  assert.equal(form.$("h1").textContent, "Enter your code");
  const verify = form.button("Verify"), sent = noticeAfter(verify)!;
  assert.equal(sent.getAttribute("role"), "status");
  assert.equal(sent.querySelector(".auth-notice__title")?.textContent, "Check your email");
  assert.equal(form.button("Send me a new code (60s)").disabled, true, "the 60 second cooldown");
  // An incomplete code is a field error on the code, announced and tied to its boxes.
  await form.submit();
  const group = form.$("fieldset.ds-otp");
  assert.equal(describedBy(group)[0]?.textContent, "Enter all 6 digits of the code.");
  assert.equal(noticeAfter(verify), null);
  // A wrong code is an alert under Verify.
  answer = () => Response.json({ error: "That code is not right. 4 tries left." }, { status: 400 });
  await form.fill("#launch-code-1", "123456");
  await form.settle();
  const wrong = noticeAfter(form.button("Verify"));
  assert.equal(wrong?.getAttribute("role"), "alert");
  assert.equal(wrong?.querySelector(".auth-notice__title")?.textContent, "Wrong code");
  assert.equal(wrong?.querySelector(".auth-notice__body")?.textContent, "That code is not right. 4 tries left.");
  await form.unmount();
});

test("launch: the limit names the wait, Opens soon is a status under Send code, and a lost connection is an alert there", async () => {
  const form = await mount(h(LaunchFlow));
  await form.fill("input[name=email]", "player@example.test");
  answer = () => Response.json({ opensSoon: true, message: "Account activation opens soon." });
  await form.submit();
  let notice = noticeAfter(form.button("Send code"))!;
  assert.equal(notice.getAttribute("role"), "status");
  assert.equal(notice.querySelector(".auth-notice__title")?.textContent, "Opens soon");
  answer = () => Response.json({ error: "Too many codes were asked for from this connection. Try again later.", retryAfter: 600 }, { status: 429 });
  await form.submit();
  notice = noticeAfter(form.button("Send code"))!;
  assert.equal(notice.getAttribute("role"), "alert");
  assert.equal(notice.querySelector(".auth-notice__body")?.textContent, "Too many attempts. Try again in 10 minutes.");
  answer = () => { throw new TypeError("offline"); };
  await form.submit();
  assert.equal(noticeAfter(form.button("Send code"))?.querySelector(".auth-notice__body")?.textContent, OFFLINE);
  await form.unmount();
});

test("launch: the 6th digit and Verify send one request; a new code is one request and Verify waits; the password stays off while leaving", async () => {
  let release: (response: Response) => void = () => undefined;
  const hold = () => new Promise<Response>(resolve => { release = resolve; });
  const reply = async (response: Response) => act(async () => { release(response); await new Promise(resolve => setTimeout(resolve, 10)); });
  const form = await mount(h(LaunchFlow));
  await form.fill("input[name=email]", "player@example.test");
  answer = hold;
  await act(async () => { form.$<HTMLFormElement>("form").requestSubmit(); form.$<HTMLFormElement>("form").requestSubmit(); });
  assert.equal(form.button("Sending…").getAttribute("aria-disabled"), "true");
  assert.equal(requests.length, 1, "Send code");
  await reply(Response.json({ cooldownSeconds: 0 }));

  requests.length = 0; answer = hold;
  await form.fill("#launch-code-1", "123456");
  await form.settle();
  await form.press(form.button("Checking…"));
  await form.submit();
  assert.equal(requests.length, 1, "Verify");
  assert.equal(form.button("Send me a new code").disabled, true);
  await reply(refuse(400));

  requests.length = 0; answer = hold;
  await form.press(form.button("Send me a new code"));
  const again = form.button("Send me a new code");
  assert.equal(again.getAttribute("aria-disabled"), "true");
  assert.equal(again.getAttribute("aria-busy"), "true");
  assert.equal(form.button("Verify").disabled, true, "Verify waits");
  assert.ok(form.$<HTMLFieldSetElement>("fieldset.ds-otp").disabled);
  await form.press(again);
  assert.equal(requests.length, 1, "Send me a new code");
  await reply(Response.json({ cooldownSeconds: 60 }));

  answer = () => Response.json({});
  await form.fill("#launch-code-1", "654321");
  await form.settle();
  await form.fill("input[name=password]", "long-enough-1"); await form.fill("input[name=confirmPassword]", "long-enough-1");
  requests.length = 0;
  await form.submit();
  assert.deepEqual(assigned, ["/"]);
  const saving = form.button("Saving…");
  assert.equal(saving.getAttribute("aria-disabled"), "true");
  await form.press(saving);
  assert.equal(requests.length, 1, "Set password");
  await form.unmount();
});
