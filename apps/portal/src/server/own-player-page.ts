import { cache } from "react";
import { cardPosition, eligibleCountries } from "@/lib/player-detail";
import { getPassportRegion } from "@/lib/passport-region";
import type { PlayerDetail } from "@/lib/player-detail";
import { db } from "./db";
import { GhlError, ghlConfig } from "./ghl";
import { OWN_CONTACT_EVENTS, ownContactFromCopy, resolveOwnContact } from "./own-contact";
import type { OwnContact } from "./own-contact";
import { afterResponse } from "./ghl-copy-runtime";
import { getOwnPlayerDetail, getOwnPlayerJourney } from "./player-detail";
import { playerForPage, portalPlayer } from "./portal-page";
import type { OwnJourney } from "./player-detail";
import type { WizardStep } from "@/lib/player-wizard";

/**
 * Issue #538 (PRD #535, AC 6): the signed-in player's contact from D1 alone, once per request (`ownContactFromCopy`: the D1 copy, a stale one refreshed after the response).
 * The only contact read before the shell. `no_copy`: only GHL can answer, so it waits for a streamed section (`ownContact`).
 */
// Keyed by plain values: React's cache compares arguments by identity, and each session() call may answer a new object.
const copyOnce = cache(async (id: string, email: string, name: string) => ownContactFromCopy(await ghlConfig(), await db(), { id, email, name }, afterResponse));
const ownContactCopy = (account: { id: string; email: string; name: string }) => copyOnce(account.id, account.email, account.name);

/**
 * The signed-in player's contact, resolved once per request for the sidebar's steps and the page (one profile read). Quiet: the page (Home or My profile) logs a refusal once;
 * the layout alone (Settings and other pages) does not. Issue #538: D1 first (`copyOnce`); only a contact with no copy is read from GHL live, and only from the page body or a
 * streamed section, never before the shell.
 */
const resolveOnce = cache(async (id: string, email: string, name: string): Promise<OwnContact> => {
  const fast = await copyOnce(id, email, name);
  return fast.status === "no_copy" ? resolveOwnContact(await ghlConfig(), await db(), { id, email, name }, { quiet: true }) : fast;
});
const ownContact = (account: { id: string; email: string; name: string }) => resolveOnce(account.id, account.email, account.name);

/** Issue #702: the player this page serves and their own contact (resolved once per request, D1 copy first), for /player/shortlist. Non-players go to their own home. */
export async function ownPlayerContact(): Promise<{ player: Awaited<ReturnType<typeof playerForPage>>["player"]; own: OwnContact }> {
  const { player } = await playerForPage();
  return { player, own: await ownContact(player) };
}

/**
 * The signed-in player's own record for the wizard, Home and My profile (issue #143; plan 0073 before it). Anyone who is not a player goes to their own home.
 * `detail` is missing when the account has no record yet (the pages say the profile is being set up) or when it could not be read (`failure` says why). Read only.
 */
export async function ownPlayerPage(): Promise<{ detail?: PlayerDetail; accountId?: string; failure: string }> {
  const { player } = await playerForPage();
  try {
    const resolved = await ownContact(player);
    if (resolved.status !== "ready") console.warn(JSON.stringify({ event: OWN_CONTACT_EVENTS[resolved.status] }));
    const own = await getOwnPlayerDetail(await ghlConfig(), await db(), player, resolved);
    return own.status === "ready" ? { detail: own.detail, accountId: player.id, failure: "" } : { failure: "" };
  } catch (error) {
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_home_page_failed" }));
    return { failure: error instanceof GhlError ? error.message : "Your profile could not be loaded. Try again." };
  }
}

/**
 * The signed-in player's wizard steps for the sidebar (issue #143), on every player page: `getOwnPlayerSteps` (the same gate and status columns as Home, not the full record).
 * Cached per request. undefined for anyone who is not a player, or when the steps could not be read (the sidebar then shows no step list rather than wrong states).
 */
export const ownPlayerSteps = cache(async (): Promise<WizardStep[] | undefined> => (await ownPlayerJourney())?.steps);

/** Issue #368: the same read with the statuses behind the steps, for the journey tracker. Cached per request; undefined as `ownPlayerSteps`. */
export const ownPlayerJourney = cache(async (): Promise<OwnJourney | undefined> => {
  const player = await portalPlayer();
  if (!player) return undefined;
  try {
    return await getOwnPlayerJourney(await ghlConfig(), await db(), player, await ownContact(player));
  } catch (error) {
    // As ownPlayerPage: a GHL failure (a player with no D1 copy while GHL is down) is not logged; Home shows it.
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_sidebar_steps_failed" }));
    return undefined;
  }
});

/**
 * Issue #538 (PRD #535, AC 6): the wizard steps for the layout's live check before the shell (`playerLiveNow`), from D1 only: the same steps as `ownPlayerSteps` when the
 * contact has a D1 copy (one shared read), else undefined, so the live check falls back to the D1 migration date (`playerIsLive`). Never GHL.
 */
export const ownPlayerStepsFromCopy = cache(async (): Promise<WizardStep[] | undefined> => {
  const player = await portalPlayer();
  if (!player) return undefined;
  try {
    if ((await ownContactCopy(player)).status === "no_copy") return undefined;
    return await ownPlayerSteps();
  } catch {
    console.error(JSON.stringify({ event: "player_live_steps_failed" }));
    return undefined;
  }
});

/**
 * Issue #538: `ownPlayerProfile` from D1 only, for the unpaid Home the gate builds before the shell (`gateFor`). With no D1 copy: the empty profile (as a read failure).
 */
export const ownPlayerProfileFromCopy = cache(async (): Promise<{ positions: string[]; passports: string[]; passportRegion: "EU" | "Non-EU" | "" }> => {
  const player = await portalPlayer(), none = { positions: [], passports: [], passportRegion: "" as const };
  if (!player) return none;
  try {
    const own = await ownContactCopy(player);
    return own.status === "ready" ? { positions: own.player.positions, passports: own.player.passportCountry, passportRegion: getPassportRegion(own.player.passportCountry) } : none;
  } catch {
    return none;
  }
});

/** The countries the signed-in player can play for (their passport countries), for the profile card's flags (issue #171). Cached per request; empty for anyone who is not a player, with no record, or on a read failure. */
export const ownPlayerCountries = cache(async (): Promise<{ code: string; name: string }[]> => {
  const player = await portalPlayer();
  if (!player) return [];
  try {
    const own = await ownContact(player);
    return own.status === "ready" ? eligibleCountries(own.player.passportCountry) : [];
  } catch {
    return [];
  }
});


/** The signed-in player's playing position for the player identity's position and mini pitch (issue #171): the first of GHL's primary and secondary positions, from the same per-request contact read as the flags. undefined for anyone who is not a player, with no position, no record, or on a read failure. */
export const ownPlayerPosition = cache(async (): Promise<{ code: string; name: string } | undefined> => {
  const player = await portalPlayer();
  if (!player) return undefined;
  try {
    const own = await ownContact(player);
    return own.status === "ready" ? cardPosition(own.player.positions) : undefined;
  } catch {
    return undefined;
  }
});

/**
 * Issue #179: what the unpaid Home needs from the signed-in player's contact: the positions, the passport countries and their region (EU, Non-EU, or "" when none is recorded).
 * Cached per request, from the same contact read as the flags. Empty for anyone who is not a player, with no record, or on a read failure.
 */
export const ownPlayerProfile = cache(async (): Promise<{ positions: string[]; passports: string[]; passportRegion: "EU" | "Non-EU" | "" }> => {
  const player = await portalPlayer(), none = { positions: [], passports: [], passportRegion: "" as const };
  if (!player) return none;
  try {
    const own = await ownContact(player);
    return own.status === "ready" ? { positions: own.player.positions, passports: own.player.passportCountry, passportRegion: getPassportRegion(own.player.passportCountry) } : none;
  } catch {
    return none;
  }
});
