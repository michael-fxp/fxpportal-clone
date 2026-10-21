import test from "node:test";
import assert from "node:assert/strict";
import { requireSameOrigin } from "../src/server/security";
import { validatePlayerDetails } from "../src/server/users";

test("mutations require a matching Origin header",()=>{
 assert.throws(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH"})),(error:unknown)=>error instanceof Response&&error.status===403);
 assert.throws(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH",headers:{origin:"https://evil.test"}})),(error:unknown)=>error instanceof Response&&error.status===403);
 assert.doesNotThrow(()=>requireSameOrigin(new Request("https://portal.test/api/users",{method:"PATCH",headers:{origin:"https://portal.test"}})));
});
test("player activation data requires a date of birth and guardian data for minors",()=>{
 assert.throws(()=>validatePlayerDetails(undefined,undefined,"Asia/Manila"));
 assert.throws(()=>validatePlayerDetails("2014-10-20",undefined,"Asia/Manila"));
 assert.doesNotThrow(()=>validatePlayerDetails("2000-01-01",undefined,"Asia/Manila"));
 assert.doesNotThrow(()=>validatePlayerDetails("2014-10-20",{name:"Guardian",email:"guardian@example.test",phone:"123",relationship:"Parent"},"Asia/Manila"));
});
