import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CvCard } from "../src/components/cv-card";
import type { PlayerCv } from "../src/lib/cv";
import { toPlayerView } from "../src/lib/player-detail";
import type { ActivityInput, PlayerDetail } from "../src/lib/player-detail";

// The design system's components use the classic JSX runtime under tsx.
Object.assign(globalThis, { React });

/*
 * Issue #163 (QA on PR #293): the player's own copy of the page data (`toPlayerView`) keeps the CV's file ID, so the CV step shows "Delete CV" for an own CV that waits
 * for the team's check or failed it, and never for an approved CV. Rendered from what reaches the browser.
 */
const FILE_ID = "0123456789abcdef0123456789abcdef.pdf";
const EMPTY: ActivityInput = { submissions: [], decisions: [], links: [], payments: [], pauses: [] };
const player = { id: "c-ann", name: "Ann Able", email: "ann@example.test", partners: ["Secret Club FC"], programStatus: "Active", list: null } as unknown as PlayerDetail["player"];
const detailWith = (cv: PlayerCv): PlayerDetail => ({ player, submission: null, closer: null, payment: null, pause: null, guardian: null, doneVideoUrl: null, cv, activity: [], nextAction: { kind: "none", title: "", description: "" } }) as unknown as PlayerDetail;
const playerCard = (cv: PlayerCv) => {
  const own = toPlayerView({ detail: detailWith(cv), activityInput: EMPTY, staffName: null });
  return { own, html: renderToStaticMarkup(createElement(CvCard, { cv: own.cv, oldLink: "" })) };
};

test("the player's CV step shows Delete CV for an own CV waiting for the check or failed by it, not once approved", () => {
  for (const status of ["own_check", "own_failed"] as const) {
    const { own, html } = playerCard({ status, source: "own", note: null, hasFile: true, contactId: "c-ann", reviewUrl: "https://staff.example.test/cv", fileId: FILE_ID });
    assert.equal(own.cv?.fileId, FILE_ID, `${status}: the file ID reaches the player's view`);
    assert.equal(own.cv?.contactId, undefined, `${status}: no staff-only fields`);
    assert.equal(own.cv?.reviewUrl, undefined, `${status}: no review link`);
    assert.match(html, />Delete CV</, `${status}: the button shows`);
  }
  const approved = playerCard({ status: "approved", source: "own", note: null, hasFile: true });
  assert.doesNotMatch(approved.html, /Delete CV/, "an approved CV has no Delete CV");
});
