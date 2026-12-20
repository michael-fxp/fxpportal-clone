import assert from "node:assert/strict";
import test from "node:test";
import { passwordFreeTarget } from "../src/server/password-query";
import { formPostRedirect, passwordRedirect } from "../src/server/password-redirect";

/*
 * Issue #660 (slice 6): /login and /reset-password are prerendered, so worker.ts answers a password in their query with the 307 their pages' refusePasswordInUrl
 * answered: the same page without the password and the email, every other parameter kept, headers no cache keeps. Anything else goes on (null).
 */
const request = (path: string, method = "GET") => new Request(`https://portal.example${path}`, { method });

test("GET and HEAD of /login and /reset-password with a password in the query answer 307 to the page without it and without the email", async () => {
  for (const [path, method, location] of [
    ["/login?email=a%40example.test&password=secret", "GET", "/login"],
    ["/login?password=secret", "HEAD", "/login"],
    ["/login?PASSWORD=x&next=%2Fplayer", "GET", "/login?next=%2Fplayer"],
    ["/reset-password?token=abc&password=x&confirmPassword=x", "GET", "/reset-password?token=abc"],
    ["/reset-password?Email=a%40example.test&newPassword=x&a=1&a=2", "GET", "/reset-password?a=1&a=2"],
  ] as const) {
    const response = passwordRedirect(request(path, method));
    assert.ok(response, `${method} ${path}`);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), location, path);
    assert.doesNotMatch(new URL(response.headers.get("location") ?? "", "https://portal.example").search, /secret|password|email/i);
    assert.equal(response.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(await response.text(), "");
  }
});

test("no password in the query, another method or another page goes on (null)", () => {
  for (const path of ["/login", "/login?next=/x", "/login?email=a%40example.test", "/reset-password?token=abc", "/reset-password"]) assert.equal(passwordRedirect(request(path)), null, path);
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) assert.equal(passwordRedirect(request("/login?password=x", method)), null, method);
  // The dynamic pages keep refusePasswordInUrl; /change-password with a password goes on to Next.js too (signed-out-redirect.ts).
  for (const path of ["/accept-invite?password=x", "/change-password?password=x", "/settings?password=x", "/login/?password=x", "/terms?password=x", "/api/auth/sign-in/email?password=x"]) {
    assert.equal(passwordRedirect(request(path)), null, path);
  }
});

test("passwordFreeTarget is the rule refusePasswordInUrl and worker.ts share", () => {
  assert.equal(passwordFreeTarget("/login", []), null);
  assert.equal(passwordFreeTarget("/login", [["email", "a@example.test"], ["next", "/x"]]), null, "no password: nothing to strip, the email stays");
  assert.equal(passwordFreeTarget("/settings", [["currentPassword", "x"], ["tab", "security"], ["EMAIL", "a"]]), "/settings?tab=security");
  assert.equal(passwordFreeTarget("/login", [["password", ""]]), "/login");
});

test("a form post to /login or /reset-password (the browser submitted before the script ran) answers 303 to the page, the body unread", async () => {
  for (const [path, location] of [["/login", "/login"], ["/reset-password", "/reset-password"], ["/reset-password?token=abc", "/reset-password?token=abc"], ["/login?password=x&next=%2Fa", "/login?next=%2Fa"]] as const) {
    const response = formPostRedirect(new Request(`https://portal.example${path}`, { method: "POST", body: "email=a%40example.test&password=secret", headers: { "content-type": "application/x-www-form-urlencoded" } }));
    assert.ok(response, path);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), location);
    assert.equal(response.headers.get("cache-control"), "private, no-cache, no-store, max-age=0, must-revalidate");
    assert.equal(await response.text(), "");
  }
  assert.equal(formPostRedirect(new Request("https://portal.example/login", { method: "POST", headers: { "next-action": "abc" } })), null, "a server action goes on");
  for (const method of ["GET", "HEAD", "PUT"]) assert.equal(formPostRedirect(new Request("https://portal.example/login", { method })), null, method);
  for (const path of ["/accept-invite", "/change-password", "/terms", "/api/auth/sign-in/email", "/login/"]) assert.equal(formPostRedirect(new Request(`https://portal.example${path}`, { method: "POST" })), null, path);
});
