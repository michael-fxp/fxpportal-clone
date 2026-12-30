# Busy buttons

Every onboarding button that sends, saves, uploads or opens another page turns off at the press and holds the gold top bar until its work is done (#898). The button keeps the focus (`aria-disabled` and `aria-busy`, not the native `disabled`), one hidden status line says "Working…", and an error turns the button on again with the focus on it. The code is `useBusyAction()` in `@fxp/design-system`.

## Sub-features

- `busy-off` a pressed button has `aria-disabled="true"` and `aria-busy="true"`, keeps the focus and ignores more presses: three presses send one request.
- `busy-bar` the bar (`.ds-top-loader`) shows about 150 ms after the press and goes when the answer is in. An answer in under 150 ms shows no bar. With reduced motion the bar has no transition.
- `busy-status` `.ds-top-loader-status` (`role="status"`) is empty at rest and says "Working…" while an action runs. The bar itself stays `aria-hidden`.
- `busy-leaving` after a yes that opens another page (Sign in, I have paid, Approve video, Save registration) the button stays off and the bar stays on until that page shows.
- `busy-redraw` after a yes on the same page (Send to team) the button stays off until the step that was read again is drawn.
- `busy-error` after a refusal the bar ends, the button is usable, the focus is on it and the message shows where it did before.
- `busy-long` an action of 20 seconds keeps the bar past the 15-second limit of a page change.
- `busy-two` two actions at once (a photo upload and Send to team) share one bar, which ends with the last one.
- `busy-back` a page restored by the Back button (`pageshow` with `persisted`) has a usable button.
- `busy-quiet` Continue between steps, Copy, a file chooser and a save with no press show no bar and turn nothing off. A link to another page shows the bar of #372 as before.
- `busy-staff` on the approval page one action runs at a time: the pressed button shows busy and the other buttons are off until the answer.
- `busy-guard` `apps/portal/tests/busy-buttons-guard.test.ts` fails and names the file when an onboarding screen sends without `useBusyAction`. A test covers this, not the walk.

## How to get to it (user POV)

- Signed out: `/login` (Sign in), `/launch` (the 6-digit code), `/pay/<token>` (Send receipt).
- Player: the payment step (`/player/payment`, I have paid), the CV step (`/player/home?step=cv`, Send to team), the video step (`/player/home?step=video`, Approve video).
- Staff: `Onboard Player` (`/onboarding`, Save registration), then the approval page (`/approvals/<id>`, Funds Received).

## Driving it with Playwright

Preconditions: `launch.mjs` printed `READY`, with the seed players `awaiting_payment`, `funds_received`, `funds_received_split` and `proof_uploaded`.

- **All sub-features but `busy-guard`.** Run `walks/busy-buttons.mjs`. It prints one PASS or FAIL line per expectation, with the acceptance criteria of #898 in the name, and keeps 2x pictures of each button at rest, at work and after the error. Players at 390 px, staff at 1280 px.
- **To watch or record.** `walks/busy-buttons.mjs --headed --slow 3000`: the browser shows, each answer is held for 3 seconds and each state stays for 1.5 seconds more. `--only signin,launch,receipt,paid,cv,video,staff` picks scenes, `--theme light` changes the theme, `--quick` leaves out the 20-second action.
- **By hand, one button.** Hold the answer with `page.route(url, async route => { await wait(1200); await route.fulfill({ status: 500, contentType: "application/json", body: "{}" }); })`, press the button, then read `aria-disabled`, `aria-busy`, `document.activeElement`, `.ds-top-loader` and `.ds-top-loader-status`.
- **Second view.** The walk counts the requests in its own `page.route` handler. `apps/portal/e2e/110-busy-buttons.spec.ts` drives Sign in the same way with the e2e suite.

Status: proven locally on 2026-12-30 with its walk, in the dark and the light theme.

## Gotchas

- The walk answers every send itself, so the database does not change. The real requests are one sign-in, and the CV form's own draft save. By SQL it adds a payment link and a video in review (prefix `verify898`) and sets the launch mode to `everyone`; it removes the rows and puts the setting back, also after a failure. A walk that is killed leaves them: the next run removes them first.
- Find the button's element once before the press (`locator.elementHandle()`). A busy button can have other words ("Loading…", "Signing in…"), so a locator by name waits for the old words, and its click lands after the answer as a second send.
- Press a busy button with `click({ force: true })`. Playwright counts `aria-disabled` as not enabled and waits for the button to turn on.
- Playwright answers nothing about a page while its next page is on the way. The walk reads the leaving state in the page every 50 ms into `sessionStorage`, reads it back on the next page, and takes that picture through CDP.
- Type the 6-digit code with a delay between the keys (80 ms). Without it some digits are lost.
- Funds Received asks first. The yes of that window closes with the press, so the walk reads the page's own Funds Received button.
- Save registration checks the form in the browser before it sends: the walk fills every required answer.
