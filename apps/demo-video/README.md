# Demo video: onboarding, full payment

A narrated walkthrough of the new payment flow (plans 0108 and 0109): closer setup, the one Acceptance Letter email, the letter PDF, set password, step 1 Payment, Funds received and "You're in". It is made with HyperFrames only. `assets/` (raw footage, voiceover) and `out/` (the render) are not in git.

## Phase A: capture (local)

1. Portal: `pnpm dev` in `apps/portal` on port 3003, with `GHL_READ_ONLY=1` and `GHL_API_BASE=http://127.0.0.1:4599`. Migrations up to 0040 must be applied (`pnpm db:migrate:local`). The `payment_flow_v2` setting must be on, placeholder bank details must be stored, and the admin must be a funds reviewer (`seedSettingsSql` in `src/server/payment-flow-seed.ts`).
2. Acceptance Letter PDF: `npx wrangler dev --port 8787` in `apps/welcome-pdf`.
3. Mail frames: `python3 -m http.server 8765 --bind 127.0.0.1` in the mail folder (`MAIL_DIR`, default `/tmp/demo/mail`).
4. Mail builder: a temporary `apps/portal/scripts/.demo-mails.tmp.ts`. It builds `letterMail` (with the D1 invite link, token masked) and `youreInMail` with the portal's own code, and it fetches the letter PDF from `POST /letter`. Create it for the run, delete it after, and never commit it.
5. Browser: a separate Helium on a copy of the profile, with only MultiLogin Tabs loaded:
   `open -n -a Helium --args --user-data-dir=/tmp/helium-debug --remote-debugging-port=9222 --start-fullscreen --no-first-run --disable-extensions-except=<MultiLogin dir> --load-extension=<MultiLogin dir>`
6. Run `node capture/capture.mjs`. It writes `capture/marks.json` and `assets/raw.mp4`.
   - Inputs: `PASSWORD_FILE` (the local staff password, never printed), `CLOSER_EMAIL`, `ADMIN_EMAIL`, and `SEED` (optional).
   - Faker makes a new player for each run: name, `<first>.<last>.<n>@example.test` and +1 202 555 01xx. The seed is in `marks.json`.

Afterwards, quit that Helium and stop the servers. Then delete `/tmp/helium-debug`, the frames, the mail files and the temporary mail builder.

## Phase B: compose, narrate, render

```sh
node scripts/voiceover.mjs   # assets/vo/step-<n>.wav from script.md (Kokoro af_heart, -16 LUFS)
node scripts/build.mjs       # index.html from capture/marks.json + assets/vo/lines.json
npx hyperframes check
npx hyperframes snapshot --at <times>
npx hyperframes render -o out/full-payment.mp4 --fps 30 --quality looks --video-frame-format png
```

`index.html` is generated. Edit `scripts/build.mjs` or `script.md` and build again.

- **Speed:** clicks and hovers play at 1x. Moves between them, typing and page loads are faster. Each step lasts at least as long as its voiceover line, so no sentence is cut.
- **Overlays:** the 8-step stepper (top left), the info card (bottom right) and the burned-in voiceover line (bottom centre).
- **Masks:** full bank numbers are masked from the boxes logged at capture. The set-password token never appears on screen. The only email addresses shown are `@example.test` test addresses.
