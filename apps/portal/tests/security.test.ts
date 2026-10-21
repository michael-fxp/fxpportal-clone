import test from "node:test";
import assert from "node:assert/strict";
import { requireSameOrigin } from "../src/server/security";

test("mutations require a matching Origin header",()=>{
 assert.throws(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH"})),(error:unknown)=>error instanceof Response&&error.status===403);
 assert.throws(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH",headers:{origin:"https://evil.test"}})),(error:unknown)=>error instanceof Response&&error.status===403);
 assert.doesNotThrow(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH",headers:{origin:"https://portal.test"}})));
});
test("same-origin validation uses the incoming Host when Next normalizes the URL", () => {
 const request = (origin: string) => new Request("http://localhost:3000/api/auth/sign-in/email", {
  method: "POST", headers: { host: "127.0.0.1:3000", origin },
 });
 assert.doesNotThrow(() => requireSameOrigin(request("http://127.0.0.1:3000")));
 for (const origin of ["http://evil.test", "http://127.0.0.1:4000", "https://127.0.0.1:3000", "null", "http://localhost:3000"]) {
  assert.throws(() => requireSameOrigin(request(origin)), (error: unknown) => error instanceof Response && error.status === 403);
 }
});
