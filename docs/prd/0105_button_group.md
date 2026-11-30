# Plan: ButtonGroup

Status: built, not deployed (16 Nov 2026, portal 0.3.100; change 1: approval and CV review actions grouped).

Add a design-system `ButtonGroup`: related actions on one object joined in one rounded box with thin inset dividers, like the reference (uiarc.dev button group, without its animations). Use it in the portal where a row of spaced buttons is a set of related actions.

## Scope

In: DS `ButtonGroup`, `ButtonGroupItem`, `ButtonGroupLink`, `ButtonGroupText`, `buttonGroupItemClass`; icons `share`, `archive`, `minus`; story and DS test; portal rows listed under As built; tests; portal 0.3.99; PLAN_STATUS.
Out: animations (the reference's gliding hover); split buttons; toggles (use `SegmentedControl`); modal footers.

## Requirements

- One rounded container, 1px border, thin inset vertical dividers between segments.
- Sizes `md` (40px) and `sm` (32px); variants `default` (outlined surface) and `solid` (ink fill).
- Segments with icon and label, or icon only (`aria-label`, also used as `title`).
- Optional trailing chevron segment with a menu of more actions (DS `ActionMenu`, a Radix menu).
- `role="group"` with `aria-label`; native buttons and links (Tab, Enter, Space); focus-visible ring per segment; static hover and pressed backgrounds; no transition or animation.
- Colours from theme tokens (`--surface`, `--line`, `--ink`, `--canvas`, `--surface-subtle`, `--soft`, `--focus`), so light and dark need no separate rules. In the dark detail-header band the default group uses the `--hero-*` tokens.

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | The DS already exported `ButtonGroup` (the single-choice pill field, a radio group). | Renamed it to `ChoiceGroup` (`RadioGroup` and `ChoiceCard` stay); the new action group takes the name `ButtonGroup`. | The task asks for `ButtonGroup`; the old name was misleading (it is a choice field) and nothing in the portal imported it, so the rename touched only the DS story, preview and README. |
| 2 | Menu for extra actions: DS `Dropdown` or `ActionMenu`? | `ActionMenu` with a chevron trigger. | `Dropdown` is a single-select listbox (it keeps a value); a list of commands is a menu (`role="menu"`), which `ActionMenu` already gives with keyboard support. |
| 3 | Keep `JoinedButtonGroup`? | Kept, unchanged. | It is the equal-width outlined export bar and the base of `SegmentedControl`; replacing it is outside this plan. |
| 4 | Router links inside a group | `buttonGroupItemClass()` on Next `Link`; `ButtonGroupLink` for a plain anchor. | Keeps client navigation and modifier clicks. |
| 6 | Change 1 (16 Nov 2026, human request): group the approval decisions and the CV Review actions too? | Yes. Approval: payment link, Approve, Request changes, Put on hold in one `ButtonGroup` "Actions" (variant default). CV Review: Open PDF, Approve, Fail the check in one `ButtonGroup` "CV check". This replaces the earlier "kept separate" rows for both. | Asked for by the human. The segments look alike, so each action now carries its meaning with a Phosphor icon and its label (check-circle Approve, arrow-u-turn-left Request changes, pause Put on hold; x-circle Fail the check). The primary/secondary/destructive emphasis these rows had is dropped; behaviour, disabled and loading states, modals, confirmations and the CV Approve lock are unchanged. |
| 7 | Change 1: these rows are too long for a 375px phone (the approval row is about 560px). | New opt-in `stack` prop: at 560px and narrower the group stacks its segments full width, one per row, with horizontal inset dividers. Used on both rows; other groups unchanged. | Keeps one box on phones without horizontal overflow; opt-in so the short table-row groups stay inline. |
| 5 | Segment radius | Container padding 2px; each segment has its own rounded hover background; no overflow clip. | A clip would cut off the menu, which renders next to its trigger. |

## As built

DS: `apps/shared/design-system/src/components/button-group.tsx` (new), `choice-group.tsx` (renamed from `button-group.tsx`), styles in `src/styles/item.css`, story `src/stories/button-group.stories.tsx` (Overview: Share | Duplicate | Archive | chevron, zoom − | 100% | +, solid Save | Preview; Sizes; Solid; Disabled and loading), test `tests/button-group.test.tsx`.

Converted (behaviour of each button unchanged: same handlers, disabled and loading states, labels):

| Row | Change |
|---|---|
| Player Detail header (`player-detail.tsx`): Send Message (soon), Edit player (icon), Sync with GHL | One `ButtonGroup` "Player actions" |
| User detail (`user-detail.tsx`): Revoke sessions, Resend invitation | `ButtonGroup` "Account actions"; Revoke invitation and Disable account stay separate red buttons |
| Payments table row (`payments-card.tsx`): Verify, Reverse / Withdraw | `ButtonGroup` size sm "Payment actions" |
| Closer players table (`closer-players.tsx`): View, Edit | `ButtonGroup` size sm with Next `Link` segments |
| Player CV card (`cv-card.tsx`): Open CV, Replace my CV | `ButtonGroup` "Current CV" |
| Approval review (`player-approval-detail.tsx`, `DecisionControls`): Send/Resend payment link, Approve, Request changes, Put on hold (change 1) | One `ButtonGroup` "Actions"; `PaymentLinkButton` gained a `segment` prop that renders it as a `ButtonGroupItem` (dialog and notice unchanged). With no decision open, the payment link alone sits in the same group |
| CV Review detail (`cv-review-detail.tsx`): Open PDF, Approve, Fail the check (change 1) | One `ButtonGroup` "CV check"; Open PDF is a `ButtonGroupLink` with the same modal link props; Approve keeps `aria-disabled` and the lock reason |

Kept as separate buttons:

| Row | Why |
|---|---|
| Modal footers (Cancel + Save in payments, invite, user actions, player edit, player filters), `ConfirmModal`, `ReasonModal` | One primary action against Cancel: the reference's "when not to use". |
| User detail Revoke invitation, Disable account | Destructive; kept apart from the safe actions. |
| CV card choice pairs (Upload my own CV / Create one with us; Continue / Create instead; Upload / Back; Approve / Ask for a change) | A primary step against an alternative or a back step, not peer actions. |
| CV Review queue (`/cv-review`) Open PDF | One link per table row, not a row of buttons. |
| Payments card header (Add payment, Propose schedule, Edit price) | Primary action leads; the others are shown only in some states. |
| Video board toolbar (Reset order + refresh countdown) | One conditional button next to a countdown widget, not a set of actions. |

Tests: `apps/portal/tests/player-detail-ui.test.ts` header markup updated to the group. Change 1: DS `button-group.test.tsx` (`stack` modifier) and story Stack on phones; `approval-ui.test.ts` (decisions are one group, three segments), `cv-ux.test.ts` (Open PDF, Approve, Fail the check in one group; the old Fail-primary assertion removed), `payment-link-ui.test.ts` (segment mode).

## Retro

None.
