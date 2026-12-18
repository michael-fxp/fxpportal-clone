import assert from "node:assert/strict";
import test from "node:test";
import { SUGGEST_LIMIT, prefixEnd, queryWords, searchContacts } from "../src/search";
import { indexRow } from "../src/ghl";
import { openEngineDb } from "./helpers";

type Seed = { id: string; first?: string; last?: string; email?: string; type?: string };
/** Inserts contacts the way the indexer stores them (trimmed values and their lowercase copies). */
async function seed(database: D1Database, rows: Seed[]) {
  const insert = database.prepare("INSERT INTO search_contact (id, first_name, last_name, email, first_name_lc, last_name_lc, email_lc, run_id, is_lead) VALUES (?, ?, ?, ?, ?, ?, ?, 'r1', ?)");
  await database.batch(rows.map(row => {
    const stored = indexRow({ id: row.id, firstName: row.first, lastName: row.last, email: row.email, type: row.type })!;
    return insert.bind(stored.id, stored.firstName, stored.lastName, stored.email, stored.firstNameLc, stored.lastNameLc, stored.emailLc, stored.isLead ? 1 : 0);
  }));
}
const ids = async (database: D1Database, q: string) => (await searchContacts(database, queryWords(q)!)).map(contact => contact.id);

test("a typed word matches the start of the first name, the last name or the email, in any case", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [
      { id: "a", first: "Maria", last: "Lopez", email: "ml@example.com" },
      { id: "b", first: "Ana", last: "Marin", email: "ana@example.com" },
      { id: "c", first: "Zed", last: "Quinn", email: "mario.k@example.com" },
      { id: "d", first: "Bob", last: "Stone", email: "bob@example.com" },
    ]);
    assert.deepEqual((await ids(database, "mar")).sort(), ["a", "b", "c"], "first name (Maria), last name (Marin) and email (mario.k) all match");
    assert.deepEqual(await ids(database, "MARIA"), ["a"], "case does not matter");
    assert.deepEqual(await ids(database, "lop"), ["a"], "last name only");
    assert.deepEqual(await ids(database, "mario.k@ex"), ["c"], "an email prefix, with the at sign and dot");
    assert.deepEqual(await ids(database, "stone"), ["d"]);
    assert.deepEqual(await ids(database, "ria"), [], "the middle of a name does not match: prefix only");
    assert.deepEqual(await ids(database, "example"), [], "the domain part of an email does not match either");
    assert.deepEqual(await ids(database, "zz"), [], "no match is an empty list");
  } finally { await proxy.dispose(); }
});

test("a word matches every value that starts with it and stops at the first that does not", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [{ id: "a", first: "Jo", last: "Li", email: "jo@x.io" }, { id: "b", first: "Joan", last: "Li", email: "joan@x.io" }, { id: "c", first: "Jp", last: "Li", email: "jp@x.io" }]);
    assert.deepEqual((await ids(database, "jo")).sort(), ["a", "b"], "Jo and Joan start with jo; Jp comes after the range and does not");
  } finally { await proxy.dispose(); }
});

test("several words must all match, each in any of the three columns", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [
      { id: "a", first: "John", last: "Smith", email: "js@example.com" },
      { id: "b", first: "John", last: "Stone", email: "john.stone@example.com" },
      { id: "c", first: "Jane", last: "Smith", email: "jane@example.com" },
      { id: "d", first: "Sam", last: "John", email: "sam@example.com" },
    ]);
    assert.deepEqual(await ids(database, "john smi"), ["a"], "first name and last name");
    assert.deepEqual(await ids(database, "smi john"), ["a"], "the order of the words does not matter");
    assert.deepEqual((await ids(database, "john s")).sort(), ["a", "b", "d"], "Sam John: John is the last name and Sam starts with s");
    assert.deepEqual(await ids(database, "john ston"), ["b"]);
    assert.deepEqual(await ids(database, "jane js"), [], "words that fit different people match nobody");
    assert.deepEqual(await ids(database, "john smith js@"), ["a"], "three words, one of them the email");
    assert.deepEqual(await ids(database, "  john    smi  "), ["a"], "extra spaces are ignored");
  } finally { await proxy.dispose(); }
});

test("results come in first name then last name order, at most five", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [
      { id: "1", first: "Sam", last: "Zulu", email: "s1@x.io" }, { id: "2", first: "sam", last: "alpha", email: "s2@x.io" }, { id: "3", first: "Sally", last: "Beta", email: "s3@x.io" },
      { id: "4", first: "Sam", last: "Mike", email: "s4@x.io" }, { id: "5", first: "Sabine", last: "Kilo", email: "s5@x.io" }, { id: "6", first: "Sasha", last: "Echo", email: "s6@x.io" },
      { id: "7", first: "Sandy", last: "Delta", email: "s7@x.io" },
    ]);
    const found = await searchContacts(database, queryWords("sa")!);
    assert.equal(found.length, SUGGEST_LIMIT, "seven match, five come back");
    assert.deepEqual(found.map(contact => contact.id), ["5", "3", "2", "4", "1"], "Sabine, Sally, then the three Sams by last name (alpha, Mike, Zulu); Sandy and Sasha are cut off");
  } finally { await proxy.dispose(); }
});

test("Customers come before Leads, so five Leads cannot push a player out of the list", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [
      ...["Mabel", "Maddox", "Malik", "Marco", "Mason"].map((first, index) => ({ id: `lead${index}`, first, last: "Lead", type: "lead" })),
      { id: "player", first: "Mateo", last: "Player", type: "customer" },
    ]);
    assert.deepEqual(await ids(database, "ma"), ["player", "lead0", "lead1", "lead2", "lead3"], "the Customer first, then the Leads in name order");
  } finally { await proxy.dispose(); }
});

test("a contact is answered with id, email, first and last name as stored, and nothing else", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [{ id: "a", first: " Maria ", last: "Lopez", email: "Maria@Example.com" }]);
    assert.deepEqual(await searchContacts(database, ["maria"]), [{ id: "a", email: "Maria@Example.com", firstName: "Maria", lastName: "Lopez" }]);
  } finally { await proxy.dispose(); }
});

test("a contact with only a name, or only an email, is found by what it has", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [{ id: "n", first: "Nameonly" }, { id: "e", email: "emailonly@example.com" }]);
    assert.deepEqual(await ids(database, "nameo"), ["n"]);
    assert.deepEqual(await ids(database, "emailo"), ["e"]);
  } finally { await proxy.dispose(); }
});

test("percent signs, underscores and quotes are plain text, not wildcards or SQL", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    await seed(database, [{ id: "a", first: "Ann", last: "Lee", email: "ann@x.io" }, { id: "b", first: "50%off", last: "Lee", email: "p@x.io" }, { id: "c", first: "O'Brien", last: "Lee", email: "o@x.io" }, { id: "d", first: "a_b", last: "Lee", email: "u@x.io" }]);
    assert.deepEqual(await ids(database, "%a"), [], "% is not a wildcard: nothing starts with it");
    assert.deepEqual(await ids(database, "50%"), ["b"]);
    assert.deepEqual(await ids(database, "a_"), ["d"], "_ is not one-character wildcard: Ann does not match a_");
    assert.deepEqual(await ids(database, "o'br"), ["c"]);
    assert.deepEqual(await ids(database, "x' OR '1'='1"), [], "typed SQL is only text");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM search_contact").first<{ n: number }>())!.n, 4);
  } finally { await proxy.dispose(); }
});

test("the search uses the indexes on the lowercase columns", async () => {
  const { proxy, database } = await openEngineDb();
  try {
    const plan = await database.prepare("EXPLAIN QUERY PLAN SELECT id FROM search_contact WHERE (first_name_lc >= ? AND first_name_lc < ?) OR (last_name_lc >= ? AND last_name_lc < ?) OR (email_lc >= ? AND email_lc < ?)").bind("a", "b", "a", "b", "a", "b").all<{ detail: string }>();
    const text = plan.results.map(row => row.detail).join("\n");
    for (const index of ["search_contact_first_name_lc", "search_contact_last_name_lc", "search_contact_email_lc"]) assert.match(text, new RegExp(index), index);
  } finally { await proxy.dispose(); }
});

test("queryWords: 2 to 100 characters, up to 3 words, lowercased; anything else is refused", () => {
  assert.deepEqual(queryWords("John Smith"), ["john", "smith"]);
  assert.deepEqual(queryWords("  Jo  "), ["jo"]);
  assert.deepEqual(queryWords("a b c"), ["a", "b", "c"]);
  assert.equal(queryWords("a b c d"), undefined, "four words");
  assert.equal(queryWords("j"), undefined, "one character");
  assert.equal(queryWords(" j "), undefined, "one character once trimmed");
  assert.equal(queryWords(""), undefined);
  assert.equal(queryWords("   "), undefined);
  assert.equal(queryWords("x".repeat(100))?.length, 1);
  assert.equal(queryWords("x".repeat(101)), undefined, "over 100 characters");
  assert.equal(queryWords(undefined), undefined);
  assert.equal(queryWords(["ab", "cd"]), undefined, "a repeated parameter is not text");
});

test("prefixEnd is the word with its last character incremented", () => {
  assert.equal(prefixEnd("john"), "joho");
  assert.equal(prefixEnd("a"), "b");
  assert.equal(prefixEnd("z"), "{");
  assert.equal(prefixEnd("jo@"), "jo" + "A");
  assert.equal(prefixEnd("ü"), "ý", "past the ASCII range");
  assert.equal(prefixEnd("a\u{10ffff}"), "b", "a last character that cannot be incremented is dropped and the one before it is");
  assert.equal(prefixEnd("\u{10ffff}"), undefined, "nothing can follow: no upper end");
  assert.equal(prefixEnd("a\u{d7ff}"), "a\u{e000}", "the surrogate range is skipped");
  assert.equal(prefixEnd("😀"), "\u{1f601}", "a character outside the BMP is one code point");
});
