# Plan: Reusable multi-level sidebar

Adds nested items to the design system's sidebar (`SidebarNav` in `apps/shared/design-system`): a parent item with a chevron opens its children, up to three levels deep, with a vertical guide line and the current page highlighted, as in the Snow UI reference (Default > Overview > Sales Value). The portal's admin menu then uses it: **Closers** becomes a parent item.

Status: proposed, 28 Oct 2026; decisions made (see **Decisions**). Not built. Replaces the group-level `collapsible` flag of `0050`; absorbs the menu move of `0051`.

```mermaid
flowchart TB
  subgraph Sidebar["SidebarNav"]
    P1["Closers  ⌄   (parent item: icon, label, chevron)"]
    subgraph L1["children, indented, guide line"]
      C1["Dashboard"]
      C2["Onboard Player"]
      C3["My Players"]
      C4["Player Approvals (badge)"]
    end
    P2["Approved Players"]
  end
  P1 --- L1
```

## Current state (from the code)

- `SidebarItemData` (`components/app-shell.tsx`) is flat: label, icon, href, badge, disabled, hint. `SidebarGroupData` has a `title`, an optional `action` and, since `0050`, `collapsible`, which turns the group heading into a toggle (`SidebarGroup`, styles `.app-nav-toggle` and `.app-nav-sub` in `app.css` and `theme.css`). Only one level exists.
- The current page is the longest-prefix match among all hrefs (`activeHref`, `0050`); the icon rail (`data-collapsed`) shows every item as an icon.
- The portal (`src/lib/nav.ts`) builds groups; the Closers group is `collapsible` for admins only and stays flat for closers. The go-to-page search (`findDestination`, `searchPages`) and the tests walk `group.items`.
- The reference image has parents with a down chevron (open) or right chevron (closed), indented children with a thin vertical line, and the current leaf in a grey pill.

## Design

1. **Nested items.** `SidebarItemData` gets `children?: readonly SidebarItemData[]`, up to three levels (deeper children are ignored). A parent is a **toggle row** (button with `aria-expanded` and `aria-controls`, icon, label, chevron); it has no page of its own, so a page is always a leaf. A parent without children behaves as a flat item.
2. **Open state** (decided: not remembered). Parents start open and open again whenever the current page is inside them; a click toggles for the visit only. The chevron is down when open, right when closed.
3. **Look.** Each level is indented 16px with a 1px guide line (theme token) on the children list; the current leaf has the same pill as today's current item; a parent that holds the current page is set in the medium weight. Light and dark, `prefers-reduced-motion` respected.
4. **Badges.** An item shows its own badge; a parent shows the total of the numeric badges below it while it is closed (text badges such as "Soon" are ignored). This is the collapsed badge that `0051` asked for, now for every parent.
5. **Icon rail** (decided). When the sidebar is collapsed to icons, children are hidden; a parent's icon is a link to its first child that has an address, with its label as the tooltip and the badge total.
6. **Group toggle removed.** `collapsible` and the `.app-nav-toggle` group styles of `0050` go; groups keep their title and `action` only. `SidebarGroup` renders items recursively.
7. **Search and tests walk the tree.** `findDestination`, `searchPages` and the nav tests use the leaves (a parent is not a destination).
8. **Portal.** `nav.ts` defines Closers once with its children: Dashboard, Onboard Player, My Players and Player Approvals (admin only, with the pending badge, the move of `0051`). `buildNav` returns it as a **parent item for admins** and as today's flat titled group for closers (decided), who see Dashboard, Onboard Player, My Players and Settings. Approved Players stays top-level; staff see no Closers entry. Addresses, pages and API do not change.
9. **Accessibility.** The toggles are buttons reachable by Tab, opened with Enter or Space; each children list is labelled by its parent; the current leaf has `aria-current="page"`.

## Relation to the other plans

- `0051` (Player Approvals under Closers) is built here as part of the Closers children; if `0051` is implemented first, this plan moves its group badge to the parent row.
- `0050`'s follow-up (collapsible Closers group, admin only) is replaced by the parent item; the admin Playwright check keeps clicking the "Closers" toggle.

## Todo

- [ ] Design system: `children` on `SidebarItemData`, recursive `SidebarItem`, parent toggle, guide line, closed-parent badge total, rail behaviour, removal of the group `collapsible` (+ styles light and dark, README).
- [ ] Stories: "Sidebar, multi-level" with the reference structure (three levels, chevrons, a current leaf) and a rail variant.
- [ ] Tests (markup): parent toggle with `aria-expanded`, children list, three levels, deeper levels ignored, closed-parent badge total, current leaf marked and its parents open, rail link to the first child.
- [ ] Portal: `nav.ts` tree, `buildNav` for admins and closers, leaf-walking search; update `tests/dashboard.test.ts` and `e2e/50-admin.spec.ts` (Closers toggle, Player Approvals inside it, collapsed badge); read-only.
- [ ] Look at it in a browser, light and dark: three levels, open and closed, the badge, the icon rail, a phone-width drawer.
- [ ] Docs: `0050` and `0051` notes, design-system README, `PLAN_STATUS.md` row. `pnpm run check`; deploy through the normal push.

**Done when:** the design system renders a sidebar with up to three levels like the reference; the admin menu shows Closers as a parent item holding its four pages (Player Approvals with its badge, also while closed); a closer's menu is unchanged; the rail links parents to their first page; and the tests, typecheck and lint pass.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Model | Nested items replace the group toggle | One mechanism; the group heading toggle was the first step |
| Who gets it | Admins nested, closers flat | A closer's whole menu is the Closers pages; no extra click |
| Open state | Not remembered; open when the current page is inside | Same as the Closers toggle today; no cookie or flash |
| Icon rail | Top-level icons; a parent links to its first page | Keeps the rail short without a new popup |

## To confirm

- Nothing open.
