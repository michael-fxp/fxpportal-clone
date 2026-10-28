# Plan: Space the options of dropdown menus and mark the selected one

Fixes the highlight of a dropdown option that is hovered next to the selected option: today the two fills touch and read as one block, and the selected one cannot be told from a hovered one. The fix is a gap between options plus a check mark on the selected option. It is in the shared design system, so every dropdown in the portal gets it.

Status: proposed, 28 Oct 2026; decisions made (see **Decisions**). Not built. Spacing is CSS only; the check mark adds one icon to `Dropdown`. No behaviour, API or data change.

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

- [ ] Add the gap to the five selectors above.
- [ ] `dropdown.tsx` and `onboarding.css`: render the check icon on the selected option and lay the option out as a flex row (also with the logo variant of Payment method, where the logo, label and check must line up; and a long label must still wrap, not push the check out).
- [ ] Design-system test (`tests/interactions.test.tsx`): the selected option has the check, the others do not, and the check follows a changed selection.
- [ ] Look at each list in the portal and in Storybook (Forms stories), light and dark: the selected option with its neighbour hovered, the keyboard highlight, a long list scrolled to the selected row (`SelectionDropdown` positions it by `offsetTop`), a menu near the bottom of the window that flips above, and a phone width.
- [ ] Check that every closed menu stays hidden.
- [ ] `e2e/30-form.spec.ts`: open the Payment method list and expect `row-gap: 2px` on the menu (the design-system unit tests do not load CSS, so this is the one automated check).
- [ ] `pnpm run check`; deploy through the normal push.
- [ ] `PLAN_STATUS.md` row.

**Done when:** in every dropdown of the portal a hovered option never touches the selected or highlighted one, the selected option of a `Dropdown` shows a check mark, nothing else about the menus has moved, and the closed menus are still hidden.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Selected vs hovered look | Add a **check mark** to the selected option (`Dropdown`); fills stay shared | The selected row is identifiable without changing the colours. Chosen over the recommended "leave it" |

## To confirm

- Nothing open.
