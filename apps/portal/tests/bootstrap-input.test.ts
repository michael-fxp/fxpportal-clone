import test from "node:test";
import assert from "node:assert/strict";
import { parseBootstrapInput } from "../src/server/bootstrap-input";

test("piped bootstrap input retains all three fixture fields",()=>{assert.deepEqual(parseBootstrapInput(" ADMIN@example.test\r\nFixture Admin\r\nfixture-password\n"),{email:"admin@example.test",name:"Fixture Admin",password:"fixture-password"})});
