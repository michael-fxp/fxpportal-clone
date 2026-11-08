/**
 * Local QA only (plan 0076): puts test videos on the boards without walking the whole flow. Always the local database (`--local`); it cannot reach staging or production, GHL or mail.
 *
 *   pnpm --filter @fxp/portal video:seed                                   one video in every status
 *   pnpm --filter @fxp/portal video:seed --status admin_review             one video in that status (repeat --status for more)
 *   pnpm --filter @fxp/portal video:seed --editor editor@example.test      assign the editing statuses to that account
 *   pnpm --filter @fxp/portal video:seed --status player_review --revisions 3 --contact local-video-player   one video on a local player's card (see video:player)
 *   pnpm --filter @fxp/portal video:seed --clear                           remove every seeded video
 *
 * Run `pnpm --filter @fxp/portal db:migrate:local` first. The logic is `seedVideoSql` in src/server/videos.ts, tested in tests/video-api.test.ts.
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { MAX_REVISIONS, VIDEO_STATUSES } from "../src/lib/video";
import type { VideoStatus } from "../src/lib/video";
import { CLEAR_SEED_SQL, seedVideoSql } from "../src/server/videos";

const { values } = parseArgs({ options: { status: { type: "string", multiple: true }, editor: { type: "string" }, name: { type: "string" }, contact: { type: "string" }, revisions: { type: "string" }, clear: { type: "boolean" } } });
const wrangler = resolve(process.cwd(), "node_modules/.bin/wrangler");
const d1 = (sql: string) => JSON.parse(execFileSync(wrangler, ["d1", "execute", "portal-db-local", "--local", "--json", "--command", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })) as { results?: Record<string, unknown>[] }[];

if (values.clear) {
  d1(CLEAR_SEED_SQL);
  console.log("Seeded videos removed from the local database.");
} else {
  const unknown = (values.status ?? []).find(status => !(VIDEO_STATUSES as readonly string[]).includes(status));
  if (unknown) throw new Error(`Unknown status: ${unknown}. Use one of: ${VIDEO_STATUSES.join(", ")}.`);
  const statuses = (values.status?.length ? values.status : VIDEO_STATUSES) as readonly VideoStatus[];
  if (values.contact && statuses.length !== 1) throw new Error("--contact takes one --status: a player has one open video.");
  const revisions = values.revisions === undefined ? undefined : Number(values.revisions);
  if (revisions !== undefined && !(Number.isInteger(revisions) && revisions >= 0 && revisions <= MAX_REVISIONS)) throw new Error(`--revisions takes 0 to ${MAX_REVISIONS}.`);
  let editorId: string | undefined;
  if (values.editor) {
    if (!/^[^\s'"]+@[^\s'"]+$/.test(values.editor)) throw new Error("--editor takes an email address.");
    editorId = d1(`SELECT id FROM account WHERE email = '${values.editor}' COLLATE NOCASE LIMIT 1`)[0]?.results?.[0]?.id as string | undefined;
    if (!editorId) throw new Error(`No local account with the email ${values.editor}.`);
  }
  d1(seedVideoSql({ statuses, editorId, playerName: values.name, suffix: crypto.randomUUID().slice(0, 8), contactId: values.contact, revisions }));
  console.log(`Seeded ${statuses.length} video(s) in the local database: ${statuses.join(", ")}.${editorId ? ` Editing statuses are assigned to ${values.editor}.` : " No editor: they show on /video only."}`);
}
