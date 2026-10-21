import test from "node:test";
import assert from "node:assert/strict";
import { tabTarget } from "@fxp/design-system";

test("tab keyboard navigation wraps and honors Home/End",()=>{
 assert.equal(tabTarget(0,"ArrowRight",2),1);
 assert.equal(tabTarget(1,"ArrowRight",2),0);
 assert.equal(tabTarget(0,"ArrowLeft",2),1);
 assert.equal(tabTarget(1,"Home",2),0);
 assert.equal(tabTarget(0,"End",2),1);
 assert.equal(tabTarget(0,"Enter",2),0);
});
