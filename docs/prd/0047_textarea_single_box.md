# Plan: Notes textareas without the outer wrapper

Removes the outer wrapper from the two notes textareas, so each is one bordered box instead of a box inside a box: **Additional notes** on the Closer > Onboarding form and **Receipt or reference note** in the Add payment dialog of Closer > Player Detail. The option is added to the design system's `TextareaField`.

Status: built and deployed, 28 Oct 2026 (commit 888b545, GitHub run 40635355162: deploy-portal succeeded in 75 s, engine job skipped, health ready); revised the same day before building (the first version kept an outer wrapper; it is removed completely).

```mermaid
flowchart TB
  Box["Textarea box: one border, radius 12px, padding"]
  Count["0/1000 counter, right-aligned below the box"]
  Box --> Count
```

## Current state (from the code)

- `TextareaField` (`components/field.tsx`) renders `<label class="field textarea-wrap"><textarea/><span class="counter"/></label>`. The `.field` label is the **outer wrapper** (border, radius, padding, hover and focus ring); the counter sits inside it.
- On the onboarding form the field is also inside `FormField` (`.wizard-field`), whose generic `.wizard-field textarea` rule (`onboarding.css`, dark in `theme.css`) gives the textarea a second, **inner** border, radius and padding. That is the accidental double box in the screenshot. Textareas outside `.wizard-field` (the reason boxes in the Approve, Reject and Request changes dialogs) are single.
- **Additional notes** exists only on the Onboarding form (`onboarding-form.tsx`). Closer > Player Detail has no field of that name; its only notes textarea is **Receipt or reference note** in the Add payment dialog (`payments-card.tsx`, a bare `Textarea` in a `FormField`: one border, no counter).

## Design

1. **`bare` prop on `TextareaField`** (design system). Instead of the `.field` label box it renders a plain block: the `<textarea>` carries the only border, and the counter follows it below. No outer border, radius, padding, hover or focus ring.
2. **Styles** (`onboarding.css`, dark rules in `theme.css`), independent of `.wizard-field`: the textarea gets its own border in the line colour, radius 12px, padding 12px 13px, `min-height` for 3 rows, vertical resize; hover darkens the border, focus uses the accent border and the usual focus outline, invalid uses the error colour, disabled is dimmed. The counter is right-aligned below the box in the muted colour, as `.counter` is today. Theme tokens only, light and dark.
3. **Apply it.** Onboarding form: `bare` on the Additional notes `TextareaField`. Add payment dialog: replace the bare `Textarea` by `TextareaField bare` with `maxLength={NOTE_MAX}`, so it also gets the counter.
4. **Unchanged:** every other textarea (the dialog reason boxes keep the `.field` box), the limits, validation, saved data and the API. The generic `.wizard-field textarea` rule stays for other form controls.
5. **Care points:** the element is no longer a `<label>` wrapping the textarea, so the field label comes from `FormField` (check that clicking the label still focuses the textarea, on both screens); the counter does not push the layout at 1000 characters; the dialog (about 480px wide) and the form still line up.

## Todo

- [x] Design system: `bare` prop and styles (light and dark; hover, focus, invalid, disabled); a story "Textarea, single box"; a markup test (no `.field` wrapper, the counter after the textarea, default mode unchanged).
- [x] `onboarding-form.tsx`: `bare` on Additional notes.
- [x] `payments-card.tsx`: `TextareaField bare` with the counter for Receipt or reference note.
- [x] Look at both in a browser, light and dark: default, focused, filled to the limit, invalid, at 1440 px and a phone width; click the label.
- [x] Playwright (read only): the Onboarding notes box has no outer wrapper (the textarea's parent is not a `.field`) and shows the counter below it (extend `e2e/30-onboarding-form.spec.ts`); the Add payment dialog check goes in the payments spec (`60`, skipped until the flag), which only opens and cancels the dialog.
- [x] Docs: design-system README, `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push (the push is the owner's).

**Done when:** both notes boxes are one bordered box with the counter below, in light and dark, clicking the label focuses them, the other textareas look as before, and the tests, typecheck and lint pass.

## As built

- `components/field.tsx`: `TextareaField` takes `bare`. Bare renders `<div class="textarea-bare"><textarea class="textarea-bare__box"/><span class="counter"/></div>`: no `<label>`, no `.field`. `className` goes on the div; `state` (hover or focus specimen) goes on the textarea as `is-hover` / `is-focus`; `invalid` still sets `aria-invalid`. Default mode renders byte for byte as before (checked against the old component for several prop sets; the reason boxes in `modal.tsx` are untouched).
- `styles/onboarding.css`: the `.textarea-bare` rules, next to `.counter`. The box: `1px solid var(--line)`, radius 12px, padding `12px 13px`, `min-height` of 3 rows (89px at 14px / 1.5 line height), vertical resize, `var(--surface)` background. Hover: border `color-mix(in srgb, var(--ink) 30%, var(--line))` (darker in light, lighter in dark, as the other fields' hover). Focus: `var(--accent)` border and a 2px `var(--focus)` outline at offset 2px. Invalid (`aria-invalid=true`): `var(--error)`. Disabled: `var(--surface-subtle)`, opacity .48, no resize. Counter below: 11px, right-aligned, `var(--muted)` (the existing `.counter` colour rules), 6px above.
- `styles/theme.css`: one dark rule (`background`, `color`, `border-color`, `color-scheme` from tokens) at specificity (0,3,0), so the dark `.wizard-field textarea` rule cannot change the bare box; the state rules are (0,3,1) and outrank it. All colours are tokens, so light and dark need no further rules.
- Independence from `.wizard-field`: the bare box beats `.wizard-field textarea` in both themes (measured in a browser: the same border, radius, padding and height inside and outside a `FormField`). The generic `.wizard-field textarea` rule is unchanged for other controls.
- `onboarding-form.tsx`: `bare` on Additional notes. `payments-card.tsx`: the Receipt or reference note is `TextareaField bare` with `maxLength={NOTE_MAX}` (the `Textarea` import is replaced by `TextareaField`); value, disabled and onChange unchanged. `FormField` already clones its `id` onto the child and `TextareaField` spreads it onto the textarea, so the label's `for` reaches it; no change to `FormField` was needed.
- Tests: `tests/textarea-field.test.tsx` (bare markup with no `.field` and no `<label>`, the counter after the textarea, no counter without `maxLength`, the `FormField` id on the textarea, default markup unchanged); story "Textarea, single box" in `forms.stories.tsx` (default, filled to the limit, invalid, disabled, no counter); `e2e/30-onboarding-form.spec.ts` (the Additional notes textarea's parent is not a `.field`, one 1px border, the counter is the next sibling and below it, clicking the label focuses it) and `e2e/60-payments.spec.ts` (the same two checks on Receipt or reference note, inside the existing open-and-cancel test, still skipped until its flag). Playwright specs are typechecked and linted, not run (never against production).
- Looked at in a browser (Storybook headless on port 6010 with a temporary config and stories, all removed; the server I started is stopped; the Storybook on 6006 was not touched): the new story, the real `OnboardingForm` and the real `PaymentsCard` with the Add payment dialog (the payments request answered by a route stub), light and dark, 1440px and 390px wide: default, hover, focused, 1000 of 1000 characters, invalid, disabled. The counter stays right-aligned under the box, the page does not widen at the limit, the dialog (480px, 354px on a phone) and the form line up, clicking the label focuses the textarea on both screens.
- Docs: design-system README, `PLAN_STATUS.md`.

**Deviations:** none from the design. Observations, not changed: (1) in dark mode the default `.field` box (the dialog reason boxes) has a light border because the light cascade's `.field` border colour outranks the dark one; it was like that before. (2) The focus ring is the accent border plus the 2px outline, as asked; in light it reads as a double ring.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Where | Both notes fields: Additional notes (Onboarding) and Receipt or reference note (Player Detail, Add payment) | Player Detail has no Additional notes field; this covers both readings and keeps the notes boxes alike |
| How it is built | An opt-in `bare` prop on `TextareaField` | Explicit and reusable without changing the dialog reason boxes |
| Outer wrapper | Removed completely: one bordered textarea, counter below it | Requested 28 Oct; replaces the first version of this plan (outer box kept) |

## To confirm

- Nothing open.
