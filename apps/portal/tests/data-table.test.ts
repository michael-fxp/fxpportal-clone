import test from "node:test";
import assert from "node:assert/strict";
import { tablePageNumbers } from "../../shared/design-system/src/components/data-table";
import { userOrderBy } from "../src/server/users";

test("table pagination includes endpoints without unbounded button counts", () => {
  assert.deepEqual(tablePageNumbers(1, 1), [1]);
  assert.deepEqual(tablePageNumbers(3, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(tablePageNumbers(50, 100), [1, "gap", 49, 50, 51, "gap", 100]);
  assert.deepEqual(tablePageNumbers(500, 100), [1, "gap", 97, 98, 99, 100]);
});
test("user sorting accepts only known SQL columns and directions", () => {
  assert.equal(userOrderBy("name", "asc"), "u.name ASC,u.id ASC");
  assert.equal(userOrderBy("name; DROP TABLE account", "desc;--"), "u.createdAt DESC,u.id ASC");
  assert.equal(userOrderBy("constructor", "asc"), "u.createdAt ASC,u.id ASC");
});
