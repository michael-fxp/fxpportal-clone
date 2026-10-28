# Plan: Space the options of dropdown menus and mark the selected one

Fixes the highlight of a dropdown option that is hovered next to the selected option: today the two fills touch and read as one block, and the selected one cannot be told from a hovered one. The fix is a gap between options plus a check mark on the selected option. It is in the shared design system, so every dropdown in the portal gets it.

Status: built, 28 Oct 2026 (not committed, not deployed); decisions made (see **Decisions**). See **As built**. Spacing is CSS only; the check mark adds one icon to `Dropdown`. No behaviour, API or data change.

## Problem

In the Payment method list (screenshot, dark mode) the selected option (Zoho) and the hovered one (Shopify) have nearly the same rounded fill and no space between them, so they merge into one band with a notch. The same happens in light mode (selected, keyboard-highlighted and hovered options all use `#f3f3f5`).

## Cause (from the code)

- `.fxp-dropdown__menu` (`apps/shared/design-system/src/styles/onboarding.css`) is a plain block with `padding: 8px`; `.fxp-dropdown__option` has `min-height: 46px` and `border-radius: 16px` but no margin and the menu has no `gap`. Selected (`[aria-selected=true]`), keyboard (`.is-highlighted`) and `:hover` fills of neighbouring rows therefore touch.
- `.fxp-selection__menu` (Hub access) has the same layout: `.is-selected` and `:hover` rows touch.
- `ActionMenu` already avoids it with `display: grid; gap: 2px` (`admin.css`). The other suggestion lists have the same missing gap but only one highlight state each.

## Design

1. **One rule everywhere: `display: grid; gap: 2px`** on the option list, the same value as `ActionMenu`. Row height, padding, radius and colours stay as they are.
2. **Shared CSS only**, so nothing changes in the portal's components. The lists:

| List | Component | Selector (file) | Used in the portal |
|---|---|---|---|
| Dropdown options | `Dropdown`, `PaymentChannelField` | `.fxp-dropdown__menu` (`onboarding.css`) | Onboarding form: Payment method, Program, Who is the contact, Payment plan, Currency; sign-in range (`sign-in-sessions.tsx`); Window cell (`players-page.tsx`) |
| Selection options | `SelectionDropdown` | `.fxp-selection__menu` (`onboarding.css`) | Hub access (`user-detail.tsx`, `role-hub-fields.tsx`: invite and edit user) |
| Tag suggestions | `TagInput` | `.ds-tags__menu` (`controls.css`) | Player filters modal |
| Go to page results | `SearchField` | `.search-field__results` (`search.css`) | Top bar |
| Contact matches | `EmailLookupField` | `.email-lookup__results` (`email-lookup.css`) | Onboarding form: name and email fields |

3. **Check mark on the selected option** (`Dropdown` only): the selected row shows a Phosphor `check` icon (`<Icon name="check" />`, `aria-hidden`; `aria-selected` already tells assistive technology) at the right edge. The row becomes `display: flex; align-items: center; gap: 10px` with the label growing (`flex: 1; min-width: 0`), as the icon variant already does. Fills stay shared. `SelectionDropdown` rows already show a radio or check box, and the other lists have no selected state, so they get no mark.
4. **Not affected:** the native `Select` (role, status, method and closer filters) is drawn by the browser and cannot be styled, and `ActionMenu` already has the gap.
5. **Care points:** a closed menu uses the `hidden` attribute, and an author `display: grid` beats the browser's `[hidden]`; the existing `.fxp-dropdown [hidden]` and `.fxp-selection [hidden]` `!important` rules cover the first two lists, so confirm it for them. Menus are measured when they open, so the 2px per gap (10px in the six-option payment list) is picked up by the flip-above-the-field and scroll-to-selected logic.

## Todo

- [x] Add the gap to the five selectors above.
- [x] `dropdown.tsx` and `onboarding.css`: render the check icon on the selected option and lay the option out as a flex row (also with the logo variant of Payment method, where the logo, label and check must line up; and a long label must still wrap, not push the check out).
- [x] Design-system test (`tests/interactions.test.tsx`): the selected option has the check, the others do not, and the check follows a changed selection.
- [x] Look at each list in the portal and in Storybook (Forms stories), light and dark: the selected option with its neighbour hovered, the keyboard highlight, a long list scrolled to the selected row (`SelectionDropdown` positions it by `offsetTop`), a menu near the bottom of the window that flips above, and a phone width.
- [x] Check that every closed menu stays hidden.
- [x] `e2e/30-form.spec.ts`: open the Payment method list and expect `row-gap: 2px` on the menu (the design-system unit tests do not load CSS, so this is the one automated check).
- [x] `pnpm run check`; deploy through the normal push (check done; the push is the owner's).
- [x] `PLAN_STATUS.md` row.

**Done when:** in every dropdown of the portal a hovered option never touches the selected or highlighted one, the selected option of a `Dropdown` shows a check mark, nothing else about the menus has moved, and the closed menus are still hidden.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Selected vs hovered look | Add a **check mark** to the selected option (`Dropdown`); fills stay shared | The selected row is identifiable without changing the colours. Chosen over the recommended "leave it" |

## As built

- Gap: `display: grid; gap: 2px` on `.fxp-dropdown__menu` and `.fxp-selection__menu` (`onboarding.css`), `.ds-tags__menu` (`controls.css`), `.search-field__results` (`search.css`) and `.email-lookup__results` (`email-lookup.css`).
- Check mark: `dropdown.tsx` renders the option rows through a new exported `DropdownOptions` (the same markup as before) and adds `<Icon name="check" size={18} className="fxp-dropdown__check" />` after the label of the `aria-selected` option. `.fxp-dropdown__option` is now a flex row (`align-items: center; gap: 10px`) for every `Dropdown`, not only the icon variant; the label already had `flex: 1; min-width: 0`. No new colour: the check takes the option's text colour, so light and dark follow the existing theme rules.
- Tests: `tests/interactions.test.tsx` renders `DropdownOptions` with `renderToStaticMarkup` (a `Dropdown` draws its options only while open, which needs state, and there is no jsdom): only the selected option has the check, it comes after the label with `aria-hidden`, it moves when `current` changes, and no value means no check.
- `e2e/30-onboarding-form.spec.ts` (the plan said `30-form.spec.ts`): a test opens the Payment method list and expects the open menu to have `row-gap: 2px`. Typechecked and linted only; not run (it needs a signed-in session on the portal).
- Storybook: a new story, **Choices and filters > Dropdown with logos and a selected option** (`PaymentChannelField` with Zoho selected; its play function checks the check mark on Zoho only). The existing Dropdown story already had a selected value.
- Closed menus: `.fxp-dropdown [hidden]` and `.fxp-selection [hidden]` (`!important`) keep the two always-rendered menus hidden (computed `display: none` closed, `grid` open); the tag, search and contact lists are not in the DOM while closed.
- Checked in Chromium against Storybook (headless, light and dark, 700 px wide and 375 px phone): Payment method list (gap of 2px between rows, the selected Zoho and the hovered Shopify fills no longer touch, logo, label and check share one centre line, the check sits 16px from the right edge; a very long label wraps over three lines and the check stays in place), keyboard highlight, `SelectionDropdown` opened in a short window (the selected row is centred in the menu, as before), a Dropdown near the bottom (flips above the field), and the tag, search and contact lists (`row-gap: 2px`, a very long email does not widen the list).
- Deviations: the spec file is `30-onboarding-form.spec.ts`; `DropdownOptions` is a new public export (needed for the test, no consumer uses it). The selected and hovered fills are the same colour in light mode, so only the gap (and the check) tells them apart, as decided. `legacy-admin/` has its own copies of the dropdown CSS and was left alone. Not checked on the real portal.

## To confirm

- Nothing open.
