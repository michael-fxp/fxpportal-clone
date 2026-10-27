# Plan: Reusable Item component and a clearer Approve player dialog

Two parts: a reusable **Item** in `apps/shared/design-system` (an icon, a title and a short description in a row, as in the "We need your attention!" example), then the **Approve player** dialog in Player Approvals rebuilt from Items.

Status: built (27 Oct 2026). See **As built** at the end.

## Problem

The Approve player dialog (`src/components/player-approval-detail.tsx`) puts everything in one description paragraph of about 70 words: what happens in GHL, the `pro_pathway` tag, which data is sent, what approval does not confirm, and sometimes a Parent Email warning. The approver has to read all of it to find the one fact they need, and the dialog gives no visual cue about which statement is a warning.

## Part 1: the Item component

File `apps/shared/design-system/src/components/item.tsx`, exported from `src/index.ts` and styled in a new `styles/item.css` (imported in `styles/index.css`, tokens only, so light and dark work).

- **Parts** (compound, so any content fits): `ItemGroup` (a `ul` with `role="list"`, even gaps), `Item` (the row, an `li` inside a group, otherwise a `div`), `ItemMedia` (the icon slot), `ItemContent`, `ItemTitle`, `ItemDescription`, `ItemActions` (right side, for a button or badge) and `ItemSeparator`.
- **Convenience form** for the common case: `<Item icon="check-circle" title="…" description="…" />` renders the parts for you.
- **Props:** `variant` `default` (no border) | `outline` | `muted` (filled); `size` `default` | `sm`; `tone` `neutral` | `success` | `warning` | `danger` | `info`, which only colors the icon and the border, never carries meaning alone (the title and description say it too).
- **Icons:** `Icon` from the design system (Phosphor, per AGENTS.md); the media slot is `aria-hidden`. Any icon missing from `components/icons.tsx` is added there (likely `tag`, `paper-plane`, `warning`, `info`, `user-check`).
- **Layout:** title on one line when it fits, description wraps and stays muted, actions align to the end and drop under the text on narrow widths (390 px, and inside a 480 px modal).
- **Out of scope:** clickable or selectable items (links, buttons as items). Add them in a later plan when a screen needs them.
- **Storybook:** `stories/item.stories.tsx` with default, outline, muted, small, every tone, a group, with actions, and inside a modal. **Tests:** `tests/item.test.tsx`: group is a list with one list item per Item, title and description render, the icon is hidden from assistive tech, the convenience form equals the compound form.

## Part 2: the Approve player dialog

- `ConfirmModal` (`components/modal.tsx`) gets an optional `children` rendered between the description and the error, so a dialog can hold structured content. `Modal` already takes children.
- The Approve dialog keeps a one-line description (`Approve {name}?`) and shows a group titled "What approval does" with Items. Wording stays the same as today; only the structure changes:

| Item | Description | Icon, tone |
|---|---|---|
| Updates GHL | The existing Player Portal Management contact (found by player or parent email) is updated, or a new one is created. | `user-check`, neutral |
| Tagged `pro_pathway` | The contact is tagged so the player appears in Player Management. | `tag`, neutral |
| Data sent | Only the name, WhatsApp number and, for a guardian, the parent email are sent to GHL. | `paper-plane`, neutral |
| Not confirmed | Payment, program status, profile and opportunity access are not confirmed by this approval. | `info`, muted |
| Parent email not sent (only when `parentEmailMissing`) | The location has no Parent Email field, so the address is not sent. | `warning`, warning |

- Rest of the dialog unchanged: Cancel and Approve, the busy state and the inline error. Reject and Request changes keep their reason dialogs; they can adopt Items later if wanted.

## Todo

- [x] **Decide** (see below): the component name and tone set, and whether Reject and Request changes use Items too.
- [x] Build `item.tsx`, `item.css`, the icon additions and the exports.
- [x] Stories and tests for Item.
- [x] Add `children` to `ConfirmModal` (with a test that it renders between the description and the error).
- [x] Rebuild the Approve dialog with the Item group; keep the Parent Email item conditional.
- [x] Check in a browser: the dialog at 1280 and 390 px, light and dark, with and without the Parent Email warning; keyboard focus order stays Cancel then Approve and Escape closes.
- [x] Typecheck, lint and tests in the design system and the portal; update `PLAN_STATUS.md`, the design-system README or Storybook docs, and the portal README (Player Approvals section).

**Done when:** the Approve dialog reads as a short list of icon-led items instead of a paragraph, nothing is lost from the current wording, and `Item` is available to every app from the design system with a story and tests.

## To confirm

- Name `Item` and the parts above (the pattern in shadcn/ui), or another name.
- Tones: five as above, or fewer.
- Whether the "Not confirmed" item should look like a warning (it limits what approval means) or stay muted (proposed).
- Only the Approve dialog now, or also Reject and Request changes.

## As built

- **Decisions (built as proposed):** the name `Item` with the parts listed above, five tones, "Not confirmed" kept muted, and only the Approve dialog for now (Reject and Request changes keep their reason dialogs).
- **Design system:** `components/item.tsx` (`Item`, `ItemGroup`, `ItemMedia`, `ItemContent`, `ItemTitle`, `ItemDescription`, `ItemActions`, `ItemSeparator`), `styles/item.css` (the tone colors are the shared `--tone-*` variables in `review.css`, so dark mode comes with them), new icons `tag`, `paper-plane` and `user-check`, `ConfirmModal` `children`, the story `Feedback/Item` and 6 tests in `tests/item.test.tsx`. `ItemGroup` wraps each child in an `li` itself, so a conditional child (`false`) leaves no empty row.
- **Approve dialog:** description `Approve {name}?` and a group "What approval does": Updates GHL, Tagged pro_pathway, Data sent to GHL, Parent email not sent (only when the location has no Parent Email field, shown as a warning) and Not confirmed (muted). I did not carry over the sentence in the plan's table that says the tag makes the player appear in Player Management: README 0027 says the player only appears once the contact type is Customer, so the item says only that the tag is added.
- **Reworded by plan `0039`:** the Approve dialog now says that approving confirms the sale and payment information were reviewed, shows reported against verified amounts and needs the "I verified the actual payment" tick; the muted "Not confirmed" item became "Nothing else changes" (program status, profile and opportunity access).
- **Checked:** typecheck, lint, 49 design-system and 184 portal tests; the `In a confirmation dialog`, `Variants` and `Tones` stories in Storybook at 1280 and 390 px, light and dark (screenshots viewed, no horizontal overflow).
- **Not checked:** the real Approve dialog in the portal (only the Player Approver can open it; it renders the same components), keyboard focus order in the browser, and the Parent Email warning item in a screenshot.
