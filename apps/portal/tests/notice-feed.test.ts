import assert from "node:assert/strict";
import test from "node:test";
import { alertText, detectNew, NO_SEEN, NoticeFeed, retryDelay, type FeedList } from "../src/lib/notice-alerts";

/* Issue #139: new-notification detection and the request rules of the bell and the page (sequence, mark-read barrier, hidden tab, retries, sound). */
const item = (id: string, minute: number, read = false) => ({ id, title: `Title ${id}`, createdAt: `2026-11-20T10:${String(minute).padStart(2, "0")}:00.000Z`, readAt: read ? "2026-11-20T11:00:00.000Z" : null });

test("detection: the first load seeds and never alerts; a later load alerts unread unseen items only", () => {
  const first = detectNew(NO_SEEN, [item("a", 1), item("b", 2, true)], false);
  assert.deepEqual(first.fresh, [], "unread items that existed before: no toast, no sound");
  const second = detectNew(first.seen, [item("c", 3), item("a", 1), item("b", 2, true)], false);
  assert.deepEqual(second.fresh.map(entry => entry.id), ["c"]);
  assert.deepEqual(detectNew(second.seen, [item("c", 3), item("a", 1)], false).fresh, [], "an alerted item alerts once");
});

test("detection: a mark-read reload is silent and adds only read IDs, so an unrelated arrival alerts on the next check", () => {
  const seeded = detectNew(NO_SEEN, [item("a", 1)], false).seen;
  const reload = detectNew(seeded, [item("b", 2), item("a", 1, true)], true);
  assert.deepEqual(reload.fresh, []);
  assert.ok(!reload.seen.ids.has("b"));
  assert.deepEqual(detectNew(reload.seen, [item("b", 2), item("a", 1, true)], false).fresh.map(entry => entry.id), ["b"]);
});

test("detection: a failed first load seeds nothing, so the first applied load still seeds", () => {
  assert.equal(NO_SEEN.seeded, false);
  assert.deepEqual(detectNew(NO_SEEN, [item("x", 1)], true).fresh, [], "even when the first applied load is a mark-read reload");
});

test("toast text: the newest new title, with 'and N more' for the rest", () => {
  assert.equal(alertText([item("a", 1)]), "Title a");
  assert.equal(alertText([item("a", 1), item("c", 3), item("b", 2)]), "Title c and 2 more");
  assert.equal(alertText([]), "");
});

test("retry delays: 5 s, 15 s, 30 s, then the poll interval", () => {
  assert.deepEqual([0, 1, 2, 3, 9].map(retryDelay), [5000, 15000, 30000, 30000, 30000]);
});

/** A feed whose GETs resolve when the test says so. */
function harness() {
  const pending: { resolve: (list: FeedList) => void; reject: (error: Error) => void }[] = [];
  const applied: { list: FeedList; silent: boolean; sound: boolean }[] = [], failed: string[] = [], timers: { run: () => void; ms: number }[] = [];
  const env = { hidden: false };
  const feed = new NoticeFeed<FeedList>({
    load: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
    hidden: () => env.hidden,
    apply: (list, silent, sound) => applied.push({ list, silent, sound }),
    fail: message => failed.push(message),
    schedule: (run, ms) => { timers.push({ run, ms }); return timers.length; },
    cancel: () => undefined,
  });
  return { feed, pending, applied, failed, timers, env };
}
const list = (unread: number, sound = true): FeedList => ({ unread, items: [], sound });
const settle = () => new Promise(resolve => setImmediate(resolve));

test("sequence: an older response is dropped once a newer one applied", async () => {
  const { feed, pending, applied } = harness();
  void feed.request(); void feed.request();
  pending[1].resolve(list(2)); await settle();
  pending[0].resolve(list(9)); await settle();
  assert.deepEqual(applied.map(entry => entry.list.unread), [2]);
});

test("mark-read barrier: a GET started before the mark-read that returns after the post-write reload does not bring the unread state back", async () => {
  const { feed, pending, applied } = harness();
  void feed.request();               // 1: before mark-read
  void feed.changed();               // 2: the silent post-write GET
  pending[1].resolve(list(0)); await settle();
  pending[0].resolve(list(1)); await settle();
  assert.deepEqual(applied.map(entry => [entry.list.unread, entry.silent]), [[0, true]]);
});

test("mark-read barrier: a poll fired while the post-write GET is held is silent too, so it does not alert first", async () => {
  const { feed, pending, applied } = harness();
  void feed.changed();               // 1: post-write, held
  void feed.request(false);          // 2: poll
  pending[1].resolve(list(1)); await settle();
  pending[0].resolve(list(1)); await settle();
  assert.deepEqual(applied.map(entry => entry.silent), [true], "the poll's answer counts as the silent reload; the held one is older and dropped");
  void feed.request(false); pending[2].resolve(list(1)); await settle();
  assert.equal(applied.at(-1)?.silent, false, "after it applied, polls alert again");
});

test("a failed silent GET retries after 5 s, 15 s, 30 s, coalesced, and stays silent until one applies", async () => {
  const { feed, pending, applied, failed, timers } = harness();
  void feed.changed();
  pending[0].reject(new Error("down")); await settle();
  assert.deepEqual(timers.map(timer => timer.ms), [5000]);
  assert.deepEqual(failed, [], "no error shown for a silent reload");
  void feed.request(false);          // a poll while the barrier is owed: silent too
  pending[1].reject(new Error("down")); await settle();
  assert.equal(timers.length, 1, "coalesced: one retry pending");
  timers[0].run(); pending[2].reject(new Error("down")); await settle();
  assert.deepEqual(timers.map(timer => timer.ms), [5000, 15000]);
  timers[1].run(); pending[3].resolve(list(0)); await settle();
  assert.deepEqual(applied.map(entry => entry.silent), [true]);
});

test("a failed normal GET shows the error and does not retry", async () => {
  const { feed, pending, failed, timers } = harness();
  void feed.request(); pending[0].reject(new Error("Notifications could not be loaded. Try again.")); await settle();
  assert.deepEqual(failed, ["Notifications could not be loaded. Try again."]);
  assert.equal(timers.length, 0);
});

test("hidden tab: no GET runs, triggers coalesce (a mark-read keeps it silent), and one GET runs on return", async () => {
  const { feed, pending, applied, env } = harness();
  env.hidden = true;
  void feed.request(false); void feed.changed(); void feed.request(false);
  assert.equal(pending.length, 0, "no GET while hidden");
  env.hidden = false; void feed.visible();
  assert.equal(pending.length, 1, "one GET on return");
  pending[0].resolve(list(0)); await settle();
  assert.deepEqual(applied.map(entry => entry.silent), [true], "it counts as the mark-read reload");
  void feed.visible(); assert.equal(pending.length, 1, "nothing left to run");
});

test("hidden tab: a response that lands while hidden is not applied and queues one reload on return", async () => {
  const { feed, pending, applied, env } = harness();
  void feed.request();
  env.hidden = true; pending[0].resolve(list(3)); await settle();
  assert.equal(applied.length, 0, "no list, seen-ID or alert change");
  env.hidden = false; void feed.visible();
  assert.equal(pending.length, 2);
  pending[1].resolve(list(3)); await settle();
  assert.equal(applied.length, 1);
});

test("sound: each applied GET sets it, except one started before the Settings change", async () => {
  const { feed, pending, applied } = harness();
  void feed.request();               // started while sound is on
  feed.setSound(false);
  pending[0].resolve(list(1, true)); await settle();
  assert.equal(applied[0].sound, false, "the Settings change wins over the older GET");
  void feed.request(); pending[1].resolve(list(1, true)); await settle();
  assert.equal(applied[1].sound, true, "a GET started after it carries the stored value");
});
