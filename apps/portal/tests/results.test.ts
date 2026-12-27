import assert from "node:assert/strict";
import test from "node:test";
import { pickResults, resultCard } from "../src/lib/results";
import type { Result } from "../src/lib/results";
import { REGIONS, regionOf } from "../src/lib/regions";

/* Issue #184: the Results the unpaid Home shows. The two tests the issue asks for: the region fallback rule and the permission filter. Fake labels only. */
const row = (id: string, patch: Partial<Result> = {}): Result => ({
  id, label: "A.B.", country: "SE", levelTier: "Semi Pro", outcome: "signed", month: "2026-10",
  permissionConfirmed: true, permissionConfirmedAt: "2026-11-01T00:00:00.000Z", permissionConfirmedBy: "admin-1", archived: false, ...patch,
});
const ids = (rows: Result[]) => rows.map(item => item.id);

test("region fallback rule: 3 or more permitted results in the player's region, else FXP's 3 strongest overall; strongest order is deterministic", () => {
  assert.equal(regionOf("se"), "target_nordics", "the countries table of issue #790");
  assert.equal(regionOf("DE"), "target_central_eastern_europe");
  assert.equal(regionOf(null), null);
  const strong = [row("us-paid", { country: "US", outcome: "signed_paid", levelTier: "Mid-Level Pro" }), row("au-paid", { country: "AU", outcome: "signed_paid", levelTier: "Entry Pro" }),
    row("ca-paid", { country: "CA", outcome: "signed_paid", levelTier: "Entry Pro", month: "2026-11" })];
  const nordic = [row("se-trial", { outcome: "trial" }), row("no-signed", { country: "NO" }), row("ee-signed", { country: "EE", month: "2026-11" })];
  // Exactly 3 in the region: the region's own, strongest first (signed before trial; newest month first on a tie).
  assert.deepEqual(ids(pickResults([...strong, ...nordic], ["target_nordics", "target_baltics"])), ["ee-signed", "no-signed", "se-trial"]);
  // 2 in the region: FXP's 3 strongest overall (outcome, then tier highest first, then newest month, then id).
  assert.deepEqual(ids(pickResults([...strong, ...nordic.slice(1)], ["target_nordics", "target_baltics"])), ["us-paid", "ca-paid", "au-paid"]);
  // No regions saved: the 3 strongest overall. All ten regions: the 3 strongest in a region.
  assert.deepEqual(ids(pickResults([...strong, ...nordic], [])), ["us-paid", "ca-paid", "au-paid"]);
  assert.deepEqual(ids(pickResults([...strong, ...nordic], REGIONS.map(item => item.value))), ["us-paid", "ca-paid", "au-paid"]);
  // Fewer than 3 in total: those that exist. None: nothing.
  assert.deepEqual(ids(pickResults(nordic.slice(0, 2), ["target_central_eastern_europe"])), ["no-signed", "se-trial"]);
  assert.deepEqual(pickResults([], ["target_central_eastern_europe"]), []);
  // Deterministic: the input order does not change the output; the id breaks a full tie.
  const tied = [row("b"), row("a"), row("c"), row("d")];
  assert.deepEqual(ids(pickResults(tied, [])), ["a", "b", "c"]);
  assert.deepEqual(ids(pickResults([...tied].reverse(), [])), ["a", "b", "c"]);
});

test("permission filter: unpermitted and archived rows count for nothing and are never shown; a card carries no permission or extra data", () => {
  const rows = [row("se-1"), row("se-2"), row("se-unticked", { permissionConfirmed: false, permissionConfirmedAt: null, permissionConfirmedBy: null, outcome: "signed_paid" }),
    row("se-archived", { archived: true, outcome: "signed_paid" }), row("de-1", { country: "DE", outcome: "signed_paid" }), row("de-2", { country: "DE", outcome: "trial" })];
  // Only 2 permitted, live results are in the Nordic region, so the unticked and archived rows do not make it 3: the overall fallback runs, without them.
  assert.deepEqual(ids(pickResults(rows, ["target_nordics"])), ["de-1", "se-1", "se-2"]);
  assert.ok(!pickResults(rows, []).some(item => item.id === "se-unticked" || item.id === "se-archived"));
  assert.deepEqual(pickResults(rows.filter(item => !item.permissionConfirmed || item.archived), []), [], "no permitted results: the Results part is hidden");
  // What reaches the player: label, country, level, outcome and month only.
  const stored = { ...row("r1", { label: "J.", outcome: "signed_paid", month: "2026-11" }), surname: "Secretname", club: "Secret FC" } as Result;
  assert.deepEqual(resultCard(stored), { id: "r1", label: "J.", country: "Sweden", level: "Semi Pro", outcome: "Signed paid contract", month: "November 2026" });
});
