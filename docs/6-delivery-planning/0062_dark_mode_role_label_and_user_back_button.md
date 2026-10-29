# Plan: dark mode colors for the "Assigned role" field, and a Back button on the User Account Detail page

Two small fixes. (1) In dark mode the **Assigned role** label and its Admin, Staff and Closer options in the Invite user dialog are too dim; fix the cause in the shared design system so every place that uses them in the portal gets it. (2) The user detail page (`/users/<id>`) has no way back to the list; add a Back link like the other detail pages.

Status: built, not deployed.

```mermaid
flowchart LR
  subgraph Fix1["1. Dark mode colors"]
    L[".fxp-label (#344054, no dark rule)"] --> T["token colors:<br/>var(--text-secondary) / var(--ink)"]
    O[".choice-item pills<br/>dim border and selected fill"] --> D["clearer dark rules in theme.css"]
    T --> A["Invite user, Edit user,<br/>every portal use"]
    D --> A
  end
  subgraph Fix2["2. Back button"]
    U["/users/&lt;id&gt;"] -->|"Back to Users"| UL["/users"]
  end
```

## Current state (from the code)

- The label is `<legend className="fxp-label">Assigned role</legend>` in `apps/portal/src/components/role-hub-fields.tsx` (shared by Invite user and any other role/hub form). `.fxp-label` in `apps/shared/design-system/src/styles/admin.css` is a fixed `#344054` with **no `[data-theme=dark]` rule** (`theme.css` has none for it), so on the dark surface (`#1e232b`) it is almost unreadable. It is the only user of `.fxp-label` in the repo.
- The options are `RadioGroup` (`ButtonGroup`, `.choice-item` pills in `onboarding.css`). Dark rules in `theme.css` (lines 174-176) use `var(--surface)` with a `var(--line)` (`#424c5c`) border and a `--gold-surface` (`#393123`) selected fill, which on the dialog's dark surface reads as a faint outline and a barely filled Staff pill (see the screenshot).
- Other fixed light colors in the shared styles without a dark counterpart can exist (`#344054`, `#475467`, `#667085` appear in `admin.css`, `app.css`, `controls.css`, `modal.css`, `onboarding.css`); most already have a dark rule in `theme.css`.
- Detail pages for players already have a back link: `<Link className="back-link" href="..."><Icon name="left" size={16} /> Back to ...</Link>` (`player-approval-detail.tsx`, `closer-player-view.tsx`, `closers/onboarding`). `UserDetail` (`apps/portal/src/components/user-detail.tsx`) starts straight at the card with the `h1`.

## Design

1. **Label:** make `.fxp-label` use theme tokens (`color:var(--text-secondary)`), so light stays `#41434a`-ish and dark becomes `#d0d6e0`. No new class; `RoleHubFields` is unchanged. Do the same for any other design-system label rule found in step 3.
2. **Options in dark:** in `theme.css`, give `.choice-item` a visible border (`var(--muted)`-based) and a clearer selected state (gold border and `--gold-text` on a stronger fill than `--gold-surface`), keeping hover and focus rings. Light theme and the onboarding form (which shares `ButtonGroup`) must not change in light mode.
3. **Audit, "all components in the portal":** list every rule in `apps/shared/design-system/src/styles/*.css` and `apps/portal/src/app/globals.css` that sets a fixed hex text, border or background color on a surface that appears in dark mode and has no `[data-theme=dark]` override or token; fix each with a token. Components to open in dark and look at: Invite user, Edit user, Users, Approved Players, Player Approvals, Closers pages, Settings, dialogs and menus.
4. **Back button:** in `UserDetail`, above the card: `<Link className="back-link" href="/users"><Icon name="left" size={16} /> Back to Users</Link>`, inside `page-title` like `player-approval-detail.tsx`. Also on the "could not be loaded" state. Phosphor `left` icon already in the map.
5. **Tests:** a design-system test that `.fxp-label` has no fixed hex color (reads the CSS) and that `theme.css` has dark rules for the choice pills; a portal test that `UserDetail` renders the back link to `/users`.

## Acceptance criteria

1. In dark mode the **Assigned role** label is readable (contrast at least 4.5:1 against the dialog surface) in the Invite user dialog and anywhere else `RoleHubFields` appears.
2. In dark mode the Admin, Staff and Closer pills have a visible border, the selected one is clearly distinct (fill and text), and hover and keyboard focus are visible.
3. Light mode looks the same as before for the label, the pills and the onboarding form's choice groups.
4. The audit list is in the plan's "As built" section: each fixed-color rule found, and the token that replaced it or why it was left.
5. `/users/<id>` shows **Back to Users** at the top left; it goes to `/users`; it is keyboard reachable with a visible focus ring; it also shows when the user fails to load.
6. `pnpm run check` passes; the PR's `/fxp-verify-behavior` report shows the Invite user dialog in dark and light, the user detail page with the Back link, desktop and 390 px, with screenshots uploaded, no failed requests and no console errors.

## Todo

- [x] `.fxp-label` and the dark pill rules (steps 1 and 2).
- [x] Audit the shared styles and the portal for fixed colors without a dark rule (step 3); fix and list them.
- [x] Back link on `UserDetail` (step 4).
- [x] Tests (step 5), `PLAN_STATUS.md` row, "As built" section.
- [x] `pnpm run check`.
- [x] Make a PR when it is done.
- [x] Run `/fxp-verify-behavior` on the PR (screenshots uploaded).

- **Follow-up after the browser check:** the audit missed `[data-theme=dark] .choice-option{background:var(--surface)}` (`theme.css`). It painted the square `<label class="choice-option">` over the rounded `.choice-item` pill, so only straight border pieces and ticks showed and the selected fill was hidden. The rule is removed (the label sits inside `.choice-item`, which carries the background), and a test fails if any dark rule paints `.choice-option` again.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Where to fix the label | **In `.fxp-label` (design system)**, not in `RoleHubFields` | One fix covers every use; the cause is a missing dark rule |
| Back target | **Always `/users`** (not browser history) | Predictable; matches the other detail pages |
| Version | **Patch bump** when released | Visual fix and a small link |

## To confirm

- Nothing open. Say if the Back link should read "Back to Users" or "Back to Manage users" (the list page's heading), or if it should use browser history.

## As built

Built 29 Oct 2026 on `docs/0062-invite-role-dark-and-user-back`. Not deployed; no version bump yet (patch bump when released).

- `admin.css`: `.fxp-label` is `color:var(--text-secondary)` (light `#41434a`, dark `#d0d6e0`, 10.8:1 on the dark surface; it was `#344054`, 1.5:1). `RoleHubFields` is unchanged.
- `theme.css`: two new dark-only tokens, `--gold-selected:#4d3f1d` (a stronger selected fill than `--gold-surface`) and `--control-off:#667386` (an off switch or slider track that reaches 3:1 on the dark surface). The dark `.choice-item` rules now use `--surface-subtle` with a `--muted` border (7:1 on the surface; the old `--line` border was 1.8:1), a `--menu-surface` hover with a `--text-secondary` border, and a selected pill with the `--gold-selected` fill, a `--accent` border plus a 1px inset ring and `--gold-text` text (6.8:1). Hover and the keyboard focus ring (`--accent`) are unchanged. Every `.choice-item` rule in `theme.css` is dark only, so light mode and the onboarding form's light look still come from `onboarding.css`, which is untouched.
- `UserDetail`: `BackToUsers` (`<div className="page-title"><Link className="back-link" href="/users"><Icon name="left" size={16} /> Back to Users</Link></div>`, the markup of `player-approval-detail.tsx`) above the card. Until now the not-loaded state returned only "Loading user…" and never showed the "Could not load this account." message; the new `UserDetailPending` shows the back link and then either "Loading user…" or the error alert.
- Tests: design-system `tests/dark-styles.test.tsx` (the label has no fixed hex; dark choice-pill rules; they are dark only; the light pill rules are unchanged; each audited rule below has a token-only dark rule) and portal `tests/user-detail-ui.test.ts` (the link goes to `/users` with the left icon; loading and load-error states show it).

### Audit of fixed colors without a dark rule

Method: every rule in `apps/shared/design-system/src/styles/*.css` and `apps/portal/src/app/globals.css` with a hex color in a text, background, border or outline declaration, checked against the dark rules in `theme.css` and `globals.css`, by selector and then by property. Rules that already have a dark rule were not touched. `globals.css` had no gap (its one fixed pair, `.sign-in-status`, already has dark rules).

Fixed (dark rule added at the end of `theme.css`, tokens only):

| Rule | Fixed color | Dark replacement | Why |
|---|---|---|---|
| `.fxp-label` (`admin.css`) | `#344054` | `var(--text-secondary)` in the rule itself | 1.5:1 on the dark surface |
| `.choice-item` (`theme.css`) | dim `--line` border, `--gold-surface` | see above | the reported problem |
| `.fxp-badge--muted` | `#eef1f5` / `#475467` | `--surface-subtle` / `--muted` | the gold `.fxp-badge` dark rule won over it, so a disabled account's badge looked the same as an active one |
| `.ds-table-actions a` and `:hover` | `#41434a`, hover `#e6e7e9` | `--ink`, hover `--surface-subtle` | dark text on a dark row (row action links, used by the Storybook data table) |
| `.ds-table-avatar` (Users list) | `#f0ece3` / `#796643` | `--gold-surface` / `--gold-text` | a bright beige chip on the dark table; now matches `.app-avatar` |
| `.ds-switch` off track (Player Approver switch) | `#d3d5dc` | `--control-off` | a pale track with a white knob |
| `.ds-range__track` | `#e3e5ea` | `--control-off` | pale track on a dark surface |
| `.wizard-track` (onboarding progress) | `#edf0f5` (the light override is not scoped) | `--line` | a pale bar on the dark card |
| `.search-field__empty` | `#8b8f9a` | `--muted` | 3.4:1 on the dark menu surface |
| `.welcome-unavailable` | `#f8fafc` fill, `#cbd5e4` dashed border, `--muted` text | `--surface-subtle`, `--line` | muted text on a near-white box in a dark dialog |
| `.fxp-empty` | border `#bfcbdc` | `--line` | a bright dashed border |
| `button:focus-visible` (`base.css`) | outline `#64646d` | `--focus` | 2.7:1 on the dark surface; light is unchanged |

Left as is (reason):

| Rule | Why |
|---|---|
| `.ds-table-gap`, `.counter`, `.ds-table-page` | readable on the dark surface (5.4:1), or already covered by a token or dark rule (`.counter` is `--muted` in the unscoped light override, `.ds-table-page` is in the dark `--ink` list) |
| `.ds-table-filter__count`, `.app-badge`, `.dash-dot` tones, `.dash-stat--link:hover`, `.dash-soon span`, `.wizard-fill`, `.ds-switch` on state and knob, `.ds-range` fill and thumb | brand or status colors that read on both themes |
| `.auth-*` (sign-in panel) | an always-dark photo panel, by design |
| `.ds-toast*` | an always-dark toast, by design |
| `.search-field__clear` | a grey circle with a white mark, reads on both |
| `.welcome-pdf-frame`, `.welcome-dialog::backdrop` | the frame sits behind a white PDF page; the backdrop is a translucent scrim |
| `.channel-logo-*` | brand marks, stay as supplied |
| `.ds-table-size select` | a dead rule: the page-size control is the `fxp-dropdown`, which has dark rules |
| `.choice-option input:checked+span` and the `var(--x,#fallback)` rules (`.fxp-selection__error`, `.confirmation-icon`, the focus outlines) | dark text on the gold accent; fallbacks only apply when the token is missing |

Not looked at in a browser here; the `/fxp-verify-behavior` run on the PR does that (the last todo).
