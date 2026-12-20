import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import config from "../next.config";
import { EDGE_CACHED_PAGES } from "../src/server/edge-cache";

/*
 * Issue #660 (slice 6): /login, /reset-password and /terms are prerendered once for everyone. Nothing above or in them may read the request; the theme comes from the
 * head script (the cookie, in the browser) and, for pages with theme controls, from CookieThemeProvider in their own route group. `bundle:budget` checks the build.
 */
const source = (path: string) => readFileSync(new URL(`../src/app/${path}`, import.meta.url), "utf8");
const READS_REQUEST = /\b(cookies|headers|connection|draftMode)\(|searchParams|force-dynamic/;

test("the root layout and the 3 edge-cached pages read nothing from the request", () => {
  const root = source("layout.tsx");
  assert.doesNotMatch(root, READS_REQUEST);
  assert.match(root, /<script dangerouslySetInnerHTML=\{\{ __html: THEME_INIT_SCRIPT \}\} \/>/, "the theme is set in the head before first paint");
  assert.doesNotMatch(root, /data-theme/, "no theme in the server markup: it would be the same for every visitor");
  for (const page of EDGE_CACHED_PAGES) assert.doesNotMatch(source(`(auth)${page}/page.tsx`), READS_REQUEST, page);
});

test("every route group outside (auth) gives its pages the theme context from the cookie; the root not-found page, in every route's tree, reads no cookie", () => {
  for (const path of ["(app)/template.tsx", "(partner)/layout.tsx", "(payment)/layout.tsx", "(parent)/layout.tsx", "cv/layout.tsx", "card/layout.tsx"]) {
    assert.match(source(path), /<CookieThemeProvider>/, path);
  }
  const notFound = source("not-found.tsx");
  assert.doesNotMatch(notFound, READS_REQUEST);
  assert.doesNotMatch(notFound, /CookieThemeProvider/);
  assert.match(notFound, /<ThemeProvider><PublicLayout/, "its switch takes the preference from the head script after hydration");
  const provider = readFileSync(new URL("../src/components/cookie-theme-provider.tsx", import.meta.url), "utf8");
  assert.match(provider, /<ThemeProvider initialPreference=\{themePreference\(\(await cookies\(\)\)\.get\(THEME_COOKIE\)\?\.value\)\}>/);
});

test("the reset link (/reset-password?token=…) goes to the page that reads the token per request; /reset-password alone stays the prerendered page", async () => {
  const rewrites = await config.rewrites!();
  assert.ok(!Array.isArray(rewrites));
  assert.deepEqual(rewrites.beforeFiles, [{ source: "/reset-password", has: [{ type: "query", key: "token" }], destination: "/reset-password/link" }]);
  const link = source("(auth)/reset-password/link/page.tsx");
  assert.match(link, /export const dynamic = "force-dynamic";/);
  assert.match(link, /await refusePasswordInUrl\("\/reset-password", searchParams\);/, "a password goes back to the public address, as before");
  assert.match(source("(auth)/reset-password/page.tsx"), /<ResetPasswordForm linkToken=\{null\} \/>/, "the prerendered form never reads a token");
});
