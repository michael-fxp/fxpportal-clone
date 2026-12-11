# portal-chat

The app `apps/portal-chat` deploys as the Workers **portal-chat-staging** and **portal-chat-production** (named explicitly in `wrangler.jsonc`). The top-level config is the local dev Worker **portal-chat-local**, which is never deployed: there is no bare `portal-chat` Worker.

Private Cloudflare Worker for live messages in the portal (issue #375). One Durable Object (`ChatRoom`) per conversation sends new events to the browsers that have the conversation open. **It stores no messages.** D1 (the portal) is the only record; this Worker only fans out.

## What it does

- **Rooms.** One `ChatRoom` per conversation: `dm:<player account id>` (a player's thread with the FXP team), `group:<group id>`, `inbox:staff` (the team's list and badge) and `inbox:<player account id>` (one player's list and badge).
- **WebSocket Hibernation.** The room uses `ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose` and `webSocketError`. Each socket keeps an attachment with the account id and the side (`player` or `staff`). An idle room is evicted and costs nothing; the next publish wakes it and delivers from the attachments alone. A text `ping` gets `pong` from the runtime without waking the room. Clients only listen.
- **SQLite backend, no storage.** The class is declared with `new_sqlite_classes`, which the Workers Free plan includes. The room writes nothing to it.
- **Private.** `workers_dev: false`, `preview_urls: false`, no route. The only caller is the portal, through its service binding `CHAT`.

## How the portal uses it

1. The browser opens `GET /api/chat/socket?c=<conversation>` on the portal. The portal checks the session, the account status, the password state and the access (membership, or `messages.inbox` for staff).
2. The portal forwards the upgrade to `GET /connect` here with the header `x-chat-ticket`: `<conversation>|<account id>|<side>|<expiry>|<HMAC-SHA256>`, valid for about 60 s. The Worker and the room both check it. An unsigned, expired or wrongly signed upgrade gets 401.
3. After a message is written to D1, the portal calls `POST /publish` with `x-chat-signature` (an HMAC over the exact body) and `{ deliveries: [{ conversation, events: [{ to, author?, event }] }] }`. `to` is `all`, `player`, `staff` or `account:<id>`. The portal builds a player view and a staff view of each message, so a player never receives a staff member's name. The room sends each event as given; `author` becomes `mine: true|false` per socket and is never sent on.
4. A failed publish does not lose a message: the portal logs `chat_publish_failed` and the browser catches up on its 30 s reload.

The shared contract is in `src/protocol.ts` and `src/signing.ts`. The portal imports them as `@fxp/portal-chat/protocol` and `@fxp/portal-chat/signing`.

## Settings

One setting: `CHAT_SIGNING_KEY`, the HMAC key. It is the **same value** as `CHAT_SIGNING_KEY` in `apps/portal/.env.<environment>`.

- **Local** (`APP_ENV` local or unset): a constant development key from `src/signing.ts`. Nothing to set.
- **Staging:** encrypted in the committed `.env.staging` (dotenvx, its own key pair in the git-ignored `.env.keys`). The Worker secret `DOTENV_PRIVATE_KEY` opens it.
- **Production:** encrypted in the committed `.env.production` (its own key pair, `DOTENV_PRIVATE_KEY_PRODUCTION` in the git-ignored `.env.keys`), the same value as `CHAT_SIGNING_KEY` in `apps/portal/.env.production` (portal 0.170.2). The Worker secret `DOTENV_PRIVATE_KEY` of portal-chat-production opens it. Rotate it only if it leaks (there is no schedule): `pnpm signing-key:set --env production --rotate` here. The script makes 32 random bytes (hex) in memory, encrypts them into both files with dotenvx in process, checks both decrypt to the same value and prints only "set" and the two file names; without `--rotate` it refuses when a key exists. Then follow the release order in the portal README's release runbook: upload the secret (new key pair only), deploy portal-chat production (optional: the release workflow deploys it before the portal), release the portal. A failed run puts both files back as they were, and the script never asks where to keep a key: a new key pair stays in the local `.env.keys`.

`pnpm --filter @fxp/portal release:preflight --env production` checks both copies: `portal CHAT_SIGNING_KEY` and `portal-chat CHAT_SIGNING_KEY` (set), `CHAT_SIGNING_KEY equal in portal and portal-chat` (with both local `.env.keys`) and `portal-chat-production DOTENV_PRIVATE_KEY`.

Never commit `.env.keys`, a plain `.env` or `.env.local`. A test in the portal (`tests/env-files.test.ts`) fails if a committed value is not ciphertext.

## Local development

```sh
pnpm dev:chat                       # from the repo root: wrangler dev as portal-chat-local, APP_ENV local, development key
pnpm --filter @fxp/portal-chat dev --env staging   # staging's settings, opened with DOTENV_PRIVATE_KEY_STAGING from .env.keys
```

The portal still runs without this Worker. Its socket route answers 503 and the browser falls back to the 30 s reload. `pnpm dev:portal` runs `next dev`, which cannot pass a WebSocket upgrade through, so live delivery needs `pnpm preview:portal` (the Worker runtime) with `pnpm dev:chat` running beside it.

## Deploy

Deploys run in GitHub Actions (`deploy-portal-chat` in `.github/workflows/deploy-staging.yml` and `deploy-production.yml`), before the portal, because the portal's `CHAT` binding needs the Worker to exist. By hand:

```sh
cd apps/portal-chat
pnpm run deploy --env staging       # the Worker portal-chat-staging, with .env.staging embedded (ciphertext only)
pnpm secrets:upload --env staging   # once, after the first deploy: DOTENV_PRIVATE_KEY_STAGING from .env.keys as the Worker secret DOTENV_PRIVATE_KEY
pnpm run deploy --env production    # portal-chat-production, with .env.production embedded
pnpm secrets:upload --env production  # once per key pair: DOTENV_PRIVATE_KEY_PRODUCTION as the Worker secret DOTENV_PRIVATE_KEY
```

`secrets:upload` checks that the key opens every value of `.env.<env>` before it uploads, and pipes the key to wrangler without printing it. It changes the live Worker, so the owner runs it.

## Checks

```sh
pnpm --filter @fxp/portal-chat lint
pnpm --filter @fxp/portal-chat typecheck
pnpm --filter @fxp/portal-chat test
```

The tests cover the signing (valid, tampered, expired, wrong key, the development key only on a local run), the protocol (audiences, `mine`, never the author id), the room's fan-out with fake sockets (every socket of a room, no other room, and a room built again after hibernation), the wrangler config, and the real Worker and `ChatRoom` in wrangler's local runtime (`unstable_startWorker`): unsigned and expired upgrades are refused and a publish reaches the sockets of its room only.
