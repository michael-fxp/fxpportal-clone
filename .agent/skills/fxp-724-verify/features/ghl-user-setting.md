# GHL user of a Highlight Editor

## Sub-features
Pick, save, clear, duplicate refusal, email pre-select, failed list load, the Users list column.

## How to get to it (user POV)
Admin: Users, click the name of a staff user who has the Highlight Editors workspace.

## Driving it with ardia repl
`verify.mjs` runs each step as a function of the Playwright-style `page`: `getByRole("combobox", { name: "GHL user" })`, `selectOption`, `getByRole("button", { name: "Save GHL user" })`.

## Gotchas
- A native select's open list is not in a screenshot; the run shows it as a list box for the AC1 shot only.
- A successful Save re-renders from the server's answer. Proof needs a full reload and D1.
