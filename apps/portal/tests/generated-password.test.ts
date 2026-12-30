import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkGeneratedPassword, GENERATED_PASSWORD_LENGTH, generatedPasswordSchema, generatePassword, PASSWORD_CHARACTERS, PASSWORD_GROUPS } from "../src/lib/generated-password";

/*
 * Issue #900: the starting password of an Admin, Staff or Closer account is generated for that one account. These are the generator rules 1 to 8 of the issue.
 * The sample is the issue's fixture; the refused values are made up.
 */
const SAMPLE = "iCEqH@6$uv3BfX4$";
const RUNS = 10_000;
const groupOf = (character: string) => PASSWORD_GROUPS.find(group => group.characters.includes(character))?.name;

test("the set is the issue's 65 characters in four groups, without I O l 0 1", () => {
  assert.deepEqual(PASSWORD_GROUPS.map(group => group.characters), ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%^&*"]);
  assert.deepEqual(PASSWORD_GROUPS.map(group => group.characters.length), [24, 25, 8, 8]);
  assert.equal(PASSWORD_CHARACTERS.length, 65);
  assert.equal(new Set(PASSWORD_CHARACTERS).size, 65, "no character is in two groups");
  for (const ambiguous of "IOl01") assert.ok(!PASSWORD_CHARACTERS.includes(ambiguous), ambiguous);
});

test(`${RUNS} generated passwords: each is 16 characters of the set with all four groups; none repeats; every character and every group in every position turns up`, () => {
  const made = new Set<string>(), seen = new Set<string>();
  const groupsAt = Array.from({ length: GENERATED_PASSWORD_LENGTH }, () => new Set<string>());
  for (let run = 0; run < RUNS; run++) {
    const password = generatePassword();
    assert.equal(password.length, 16);
    assert.deepEqual(checkGeneratedPassword(password), { ok: true }, "the generator's own output passes the rule");
    assert.doesNotMatch(password, /[IOl01]/);
    [...password].forEach((character, position) => {
      const group = groupOf(character);
      assert.ok(group, "a character outside the set");
      seen.add(character); groupsAt[position]!.add(group);
    });
    for (const group of PASSWORD_GROUPS) assert.ok([...password].some(character => group.characters.includes(character)), `no ${group.name}`);
    made.add(password);
  }
  assert.equal(made.size, RUNS, "no duplicates");
  assert.deepEqual([...seen].sort(), [...PASSWORD_CHARACTERS].sort(), "every character of the set appears");
  groupsAt.forEach((groups, position) => assert.equal(groups.size, PASSWORD_GROUPS.length, `position ${position} holds every group at some point`));
});

test("no character is favoured: over the same runs each of the 65 is drawn about as often as its share", () => {
  // 12 of the 16 places draw from the whole set and 4 from one group each, so a character's share is 12/65 plus 1 over its group's size, per password.
  const counts = new Map<string, number>();
  for (let run = 0; run < RUNS; run++) for (const character of generatePassword()) counts.set(character, (counts.get(character) ?? 0) + 1);
  for (const group of PASSWORD_GROUPS) for (const character of group.characters) {
    const expected = RUNS * (12 / 65 + 1 / group.characters.length), actual = counts.get(character) ?? 0;
    assert.ok(Math.abs(actual - expected) < expected * 0.15, `${character}: ${actual} against ${Math.round(expected)}`);
  }
});

test("the generator's random values come from Web Crypto only: no Math.random and no remainder of a random byte", () => {
  const source = readFileSync("src/lib/generated-password.ts", "utf8");
  assert.doesNotMatch(source, /Math\s*\.\s*random/);
  const code = source.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  assert.doesNotMatch(code, /%/, "no remainder operator anywhere in the module (the only % is a character of the special group)");
  assert.match(source, /crypto\.getRandomValues/);
});

test("the generator asks crypto.getRandomValues for every value it uses", () => {
  const real = crypto.getRandomValues.bind(crypto);
  let calls = 0;
  // A byte that is always 0 picks the first character of every group and never moves a place away from 0: the output is fixed, so nothing else supplied a value.
  crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T) => { calls++; if (array) new Uint8Array(array.buffer).fill(0); return array; }) as typeof crypto.getRandomValues;
  try { assert.equal(generatePassword(), generatePassword()); } finally { crypto.getRandomValues = real; }
  assert.ok(calls >= 2 * (GENERATED_PASSWORD_LENGTH + GENERATED_PASSWORD_LENGTH - 1), `${calls} draws for two passwords`);
});

test("the rule check accepts the issue's sample and refuses each made-up example with its reason", () => {
  assert.deepEqual(checkGeneratedPassword(SAMPLE), { ok: true });
  for (const [value, reason] of [
    ["abc", "length"],
    ["aaaaaaaaaaaaaaaa", "missing-group"],
    ["Abcdefgh2345678x", "missing-group"],
    ["Abcdefgh!@#$%^&*", "missing-group"],
    ["abcdefgh2345!@#$", "missing-group"],
    ["ABCDEFGH2345!@#$", "missing-group"],
    ["Abcdefg2!hijkm n", "charset"],
    ["Abcdefg2!hijkmO0", "charset"],
    ["Abcdefg2!hijkmnpq", "length"],
    ["", "length"],
  ] as const) assert.deepEqual(checkGeneratedPassword(value), { ok: false, reason }, value);
});

test("the schema of both routes passes what the check passes, and its refusal never holds the value", () => {
  assert.equal(generatedPasswordSchema.parse(SAMPLE), SAMPLE);
  for (const value of ["abc", "aaaaaaaaaaaaaaaa", "Abcdefg2!hijkm n", 12345678, null, undefined, { password: SAMPLE }]) {
    const result = generatedPasswordSchema.safeParse(value);
    assert.equal(result.success, false, String(value));
    if (typeof value === "string") assert.ok(!JSON.stringify(result.error).includes(value), "the error does not repeat the value");
  }
});
