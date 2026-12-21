import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

/*
 * Issue #691: the portal's lint fails on the browser's confirm, alert and prompt, so a new one cannot get past `pnpm run check`. The probes are linted as text, with the portal's own config.
 */
const eslint = new ESLint();
const lint = async (code: string, filePath = "src/components/zz-probe.tsx") => (await eslint.lintText(code, { filePath }))[0]!.messages;

test("window.confirm, a bare confirm, alert and prompt fail, and the message names useConfirm", async () => {
  const messages = await lint(`export function probe() { if (window.confirm("Remove?")) return 1; if (confirm("Remove?")) return 2; alert("Saved"); globalThis.prompt("Name?"); return self.confirm("Remove?"); }`);
  assert.deepEqual(messages.map(message => message.ruleId), ["no-restricted-properties", "no-restricted-globals", "no-restricted-globals", "no-restricted-properties", "no-restricted-properties"]);
  assert.ok(messages.every(message => message.severity === 2), "errors, so the check fails");
  assert.match(messages[0]!.message, /useConfirm\(\)/);
});

test("it is on for tests and scripts too, and a local that is not the browser's passes", async () => {
  assert.equal((await lint(`window.confirm = () => true;`, "tests/zz-probe.test.ts")).length, 1);
  assert.equal((await lint(`export const run = () => window.alert("x");`, "scripts/zz-probe.ts")).length, 1);
  assert.deepEqual(await lint(`export function probe(askConfirm: (question: string) => boolean) { const confirm = (question: string) => question; return askConfirm("a") && confirm("b"); }`), []);
});
