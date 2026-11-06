import assert from "node:assert/strict";
import { test } from "node:test";
import { concatList, ffmpegArgs } from "../scripts/verify/video";

test("each frame lasts until the next one arrives, sorted by time", () => {
  const list = concatList([{ file: "b.jpg", seconds: 102.5 }, { file: "a.jpg", seconds: 100 }], 110);
  assert.equal(list, "ffconcat version 1.0\nfile 'a.jpg'\nduration 2.500\nfile 'b.jpg'\nduration 7.500\nfile 'b.jpg'\n");
});

test("a stop before the last frame still gives that frame a duration", () => {
  assert.match(concatList([{ file: "a.jpg", seconds: 100 }], 99), /duration 0\.100/);
});

test("no frames is an error, not an empty video", () => {
  assert.throws(() => concatList([], 100), /No frames/);
});

test("the encode drops audio and keeps one canvas size", () => {
  const args = ffmpegArgs("list.txt", "out.mp4");
  assert.ok(args.includes("-an"));
  assert.ok(args.includes("+faststart"));
  assert.match(args[args.indexOf("-vf") + 1], /pad=1600:900/);
  assert.equal(args.at(-1), "out.mp4");
});
