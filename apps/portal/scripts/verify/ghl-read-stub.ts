/**
 * Local QA only (plan 0076 PR B): a stand-in for GHL on the loopback address, so a throwaway player has a contact to read. It answers reads and refuses every write with 405, printing it.
 * Plan 0083: it also answers the contact search and the duplicate search, serves a parent contact of another type that shares the player's email, and with --players N
 * N made-up player contacts for the manual import and import by email.
 *
 *   pnpm --filter @fxp/portal video:stub                                       contact local-video-player, player@example.test, port 4976
 *   pnpm --filter @fxp/portal video:stub --cv https://example.com/cv.pdf       the contact has a CV link
 *   pnpm --filter @fxp/portal video:stub --video https://example.com/old.mp4   the contact has a video link (decision 5)
 *   pnpm --filter @fxp/portal video:stub --players 120                         120 made-up players for /players/import (more than one search page)
 *   pnpm --filter @fxp/portal video:stub --players 12 --notes 0                the players without the large closer notes (plan 0084; default 180000 characters each,
 *                                                                              so 12 players pass one 1.8 MB copy chunk)
 *   pnpm --filter @fxp/portal video:stub --players 12 --rename "local-player-001=Stub Renamed"           a roster player's GHL name changed (plan 0084 QA)
 *   pnpm --filter @fxp/portal video:stub --players 12 --program-status "local-player-001=Pause"           a roster player's Program Status changed
 *   pnpm --filter @fxp/portal video:stub --manual-cv                           also the made-up CV players of the CV Review manual (plan 0102)
 *
 * Restart it to change a link. Point the portal at it with GHL_API_BASE=http://127.0.0.1:4976.
 */
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import { MANUAL_CV_PLAYERS } from "../manual-cv-data";
import { ghlStubAnswer, stubRoster } from "./ghl-read-stub-answer";
import { LOCAL_PLAYER_NAME } from "../lib/local-player-name";

const { values } = parseArgs({ options: { email: { type: "string", default: "player@example.test" }, contact: { type: "string", default: "local-video-player" }, name: { type: "string", default: LOCAL_PLAYER_NAME }, cv: { type: "string", default: "" }, video: { type: "string", default: "" }, port: { type: "string", default: "4976" }, players: { type: "string", default: "0" }, notes: { type: "string", default: "180000" }, rename: { type: "string", multiple: true, default: [] }, "program-status": { type: "string", multiple: true, default: [] }, "manual-cv": { type: "boolean", default: false } } });
const pairs = (list: string[]) => new Map(list.map(entry => [entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1)] as const).filter(([id]) => id));
const renamed = pairs(values.rename), statuses = pairs(values["program-status"]);
const contacts = stubRoster(Number(values.players) || 0, Number(values.notes) || 0).map(contact => {
  const name = renamed.get(contact.id), [firstName, ...rest] = (name ?? "").split(" ");
  return { ...contact, ...(name ? { firstName, lastName: rest.join(" ") } : {}), ...(statuses.has(contact.id) ? { programStatus: statuses.get(contact.id) } : {}) };
});
if (values["manual-cv"]) contacts.push(...MANUAL_CV_PLAYERS.map(player => ({ id: player.contactId, type: "customer", firstName: player.firstName, lastName: player.lastName, email: player.email, tags: [] })));
const options = { email: values.email, contactId: values.contact, name: values.name, cvUrl: values.cv, videoUrl: values.video, contacts };

createServer((request, response) => {
  let body = "";
  request.on("data", chunk => { body += chunk; });
  request.on("end", () => {
    const answer = ghlStubAnswer(request.method ?? "GET", request.url ?? "/", options, body);
    if (answer.status === 405) console.error(`Refused a GHL write: ${request.method} ${request.url}`);
    response.writeHead(answer.status, { "content-type": "application/json" });
    response.end(JSON.stringify(answer.body));
  });
}).listen(Number(values.port), "127.0.0.1", () => console.log(`GHL read stub on http://127.0.0.1:${values.port}, contact ${values.contact} (${values.email}). Writes are refused.`));
