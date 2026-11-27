---
name: fxp-workflow-prd
description: Interview the CEO about the whole FutXPerform player journey, one multiple-choice question at a time (4 options, recommended first, plus a typed answer), then write one HTML PRD with Mermaid diagrams and Given/When/Then acceptance criteria ready to hand off to Playwright. Use when someone says "fxp-workflow-prd", or asks for "a single HTML file for the entire workflow" or "a PRD with acceptance criteria for Playwright". Not for one small idea (use fxp-idea-to-prd).
---

# Workflow PRD

The CEO describes the target player journey. You turn it into one HTML file that a developer can turn into Playwright tests without asking anyone a question. Issue #330 holds the decisions behind this skill.

Talk to the CEO in plain words and short sentences: questions, summaries and checkpoints. No technical words. Only the acceptance criteria use precise, technical ASD-STE100 English (see 4).

## 0. Prepare (before the first question)

1. **Earlier run.** Find the newest file in `~/.fxp/prd/` (`ls -t ~/.fxp/prd/*.html | head -1`). If one exists, read its Decisions log and its Open questions. Do not ask again what the log already answers. Ask only about what changed in the code since that file's date, and about its open questions. Tell the CEO in one line which file you continue from.
2. **Facts from the product.** Read, from `origin/main`:
   - the code in `apps/portal` (pages, routes, server rules, emails, settings), `docs/` and the plans in `docs/6-delivery-planning/`;
   - open and closed issues and PRs (`gh issue list --state all`, `gh pr list --state all`), for the issue or PR link of each fact;
   - the e2e specs in `apps/portal/e2e/*.spec.ts` and the seeded test accounts in `apps/portal/e2e/support/accounts.ts` and the seed scripts.
3. Build a fact list for each journey step: what main does today, its source (file, issue or PR), and whether it matches the step, conflicts with it, or is missing.

Do this with subagents for the reading if the context gets large. Keep only the fact list.

## 1. Reference journey and feature list

Start from this journey. Confirm each step, map it to features, and fill gaps.

**A. Before the call**
1. Application form (GHL)
2. Pre-call page and intake form (GHL)
3. Player report, acceptance letter and portal demo

**B. On the call** (the login goes out with the acceptance letter, not after payment)

4. The closer fills in the portal onboarding form (pre-filled from the application and intake forms) and sends the acceptance letter. This creates the player's account.
5. The acceptance letter email has a "Set your password" button. That email is the record.
6. WhatsApp: the same link from the admin number.
7. The link is single-use, not a password, and expires after 72 hours. The login page has "Send me a new link". Lore can resend the link from admin.
8. Parents get their own invite at their own email. They never share the player's login.

**C. Awaiting payment**

9. The player lands on "Complete your payment", the only screen they can use: package and amount from the letter, FXP bank details with a unique payment reference, "Upload proof of payment", and the offer expiry.
10. The player pays and uploads the proof, ideally while still on the call.
11. Status becomes "Payment sent, we're verifying". This unlocks Steps 1 to 5 (welcome video, confirm details, rules, CV info, footage). The team does nothing yet.
12. Ops gets an alert. The owner finds the reference in the bank and ticks "Funds received" within 24 hours. No money after 3 days: the player is flagged.
13. No proof uploaded: reminders until the offer expires. The closer is flagged, not Lore.

**D. After funds are received**

14. WhatsApp and email to the player: "You're in, go do Step 1". No new login. Player and parent get the Welcome Pack.
15. Work starts on day one: the CV is built from the info already sent; the editor gets the footage already uploaded.
16. The player approves the CV and the video. The profile goes live.
17. The portal after go-live: Opportunities, Shortlist, Messaging and the rest. Each remaining feature gets its own branch, in full depth.

**Features (30):**
1. Payment Flow (Bank Transfer & Revolut)
2. Player CV Form
3. Acceptance Letter PDF & Branded Emails
4. Contacts Card & Failed Email Alerts
5. Invoice Details Gate & Zoho Books Sync
6. Unpaid Portal Results Showcase
7. Opportunities
8. In-app Notifications
9. Price Book & Currency Conversion
10. Player Status Tracker & Feedback Tab
11. Split Payment Schedule & Overdue Lock
12. Staff Roles & Permissions
13. Activity Log with Timestamps
14. Onboard-by Countdown & Onboarding Lock
15. Profile & Opportunity Field Rules
16. Parent/Guardian Portal Login
17. Mobile-First Player Layout
18. Onboarding Form
19. Player Login & Welcome Pack PDF
20. Video Highlights
21. Unpaid Portal & Window Countdown
22. Post-Payment "You're In" Flow
23. Bulk GHL Player Import
24. GDPR Basics
25. Portal Messaging (DM & Group Chat)
26. CV Review
27. GHL Sync, Reminders & Offer Reopen
28. Custom Price & Plan Approval Gate
29. Shortlist
30. Partner Logins

A feature that fits no step (for example Bulk GHL Player Import, GDPR Basics, Activity Log, Staff Roles) goes to the **Cross-cutting** section with its own criteria. Do not force it onto a step and do not ask where it fits.

## 2. Interview

Go section by section: A, B, C, D, step 17 (one branch per remaining feature), then Cross-cutting.

For each step:

- **Facts:** state in one plain line what main already does, with its source. Do not ask about it.
- **Conflict** (the journey and main disagree, for example the login is sent after payment today): ask the CEO. Their answer becomes the criterion, tagged **Change needed**, with the current behaviour written next to it.
- **Gap** (neither the journey nor the code answers it): ask the CEO.
- **Outside the portal** (GHL forms, WhatsApp delivery, the bank): do not ask how the outside system works. Write portal-side criteria only (what the portal shows, sends, stores or logs, with GHL and WhatsApp stubbed), and list the outside part under Manual checks.

Question rules:

- One question at a time with AskUserQuestion. Start it with the section and step, for example "C · Step 12:". The question text is 20 words or fewer, not counting the prefix.
- Exactly 4 options. The first is your recommendation, with "(Recommended)" at the end of its label. Labels are 5 words or fewer. Each description is one sentence on what it means for players, parents or staff.
- The tool adds "Other" for a typed answer. That is the fifth choice. Never add your own "Other".
- Use multiSelect only when several answers can be true. Every recommended option then goes first with "(Recommended)".
- When the CEO types an answer, repeat it back in one sentence. If it is unclear, ask one follow-up.
- If an answer conflicts with an earlier answer, say so in one sentence and ask to settle it. Never pick silently.
- Decide technical details yourself. Ask only about who, what, rules, timing, wording the user sees, and priority.
- There is no question limit. Keep going until nothing in the section is open.

**Checkpoint** after each section: in plain text (not AskUserQuestion), give 3 to 6 lines: the steps confirmed, the changes needed, anything still open. Then ask with AskUserQuestion: "Continue to section X?" with options Continue (Recommended), Stop and write the file now, Go back to a step, Skip the next section. If the CEO stops, write the file now. Every unasked question goes to Open questions with a recommended answer.

## 3. Acceptance criteria

Each step gets:

- the happy path;
- every failure the journey names (expired link, no proof uploaded, money not there after 3 days, offer expired, locked screen);
- one wrong-role check (a role that must not see or do it).

Each criterion is one row with these fields:

| Field | Content |
|---|---|
| ID | `<section>-<step>.<n>`, for example `C-11.3`. Cross-cutting: `X-<feature number>.<n>`, for example `X-24.1`. Keep IDs stable across re-runs; never renumber an existing ID. |
| Tag | **Built**, **Change needed** or **New**, with the issue or PR link that proves it. |
| Given | The role, the account state and the seed data (a seeded `@example.test` account). |
| When | The page (its name and path) and the action (the exact button or link label). |
| Then | The result the user sees: text, page, state, email or message sent, lock or unlock. |
| Spec | The existing spec in `apps/portal/e2e/` that covers it, or "New test". |
| Manual | "Yes" when part of it happens outside the portal, with what to check by hand. |

Write Given, When and Then in ASD-STE100 (follow `.agent/skills/asd-ste100/SKILL.md`): one instruction or fact per sentence, approved words, no vague words such as "properly" or "quickly". Use the exact page names and button labels from the portal. Never put real personal data in the file.

## 4. Write the HTML file

Folder: `~/.fxp/prd/` (create it if missing). File: `~/.fxp/prd/YYYY-MM-DD-workflow-prd.html` (date from `date +%F`). If the name exists, add `-2`, `-3` and so on. Never write inside a repo or worktree, and create no other file.

Follow the **HTML file** and **Diagrams** rules in `.agent/skills/fxp-idea-to-prd/SKILL.md` (one self-contained file, the pinned Mermaid script, print styles, inline SVG when `mmdc` is installed, quoting rules, at most 12 nodes per diagram). Do not copy them here; read them from that file each run. Two differences: the page may be long (no 2-to-3-page target), and use `max-width` about 1100px so the criteria tables fit.

Sections, in this order:

1. **Summary:** 3 lines, plus counts: criteria by tag (Built, Change needed, New), manual checks, open questions.
2. **How to read this file:** 4 lines on IDs, tags, Given/When/Then and Manual.
3. **Open questions:** each with a recommended answer and who decides.
4. **Coverage matrix:** a table of the 30 features against steps 1 to 17 and Cross-cutting, with the criterion IDs in each cell. Every feature row and every step column has at least one ID.
5. **Player status:** one `stateDiagram-v2` with every state a player can be in (for example invited, awaiting payment, verifying, funds received, live, locked, offer expired).
6. **Sections A, B, C, D and step 17:** for each section, one line on what it shows, a `flowchart TD`, a `sequenceDiagram` where people hand off work (closer, player, parent, ops, Lore, editor, admin), the confirmed steps, then the criteria table. Step 17 has one subsection per feature. Split a flowchart that would pass 12 nodes.
7. **Cross-cutting:** its criteria table.
8. **Manual checks:** every outside-the-portal check in one list.
9. **Decisions log:** every question, the answer, whether it was the recommendation, and the date. On a re-run, keep the earlier entries and add new dated ones.

## 5. Done check (before you hand back)

- Every step from 1 to 17 and every feature from 1 to 30 has at least one criterion. If one is missing, write it or ask.
- Every criterion has ID, Tag, Given, When, Then and Spec.
- Every Mermaid block renders: run `mmdc` on each block when it is installed, with input and output in `$TMPDIR`, and delete them after. Otherwise re-read each block against the syntax rules.
- Open questions is empty, or you have asked the CEO to accept each one (one AskUserQuestion: "Accept these recommended answers?").
- `git status` in the repo shows no change made by this skill.

## 6. Hand back

Reply in plain words with:

- the file path;
- 3 lines: what the file covers, how many criteria (by tag) and manual checks, and how many open questions;
- "Double-click the file to open it. To get a PDF, choose File > Print > Save as PDF. The diagrams are included.";
- "Run fxp-workflow-prd again at any time. It continues from this file and asks only about what changed."

Do not commit the file, open a pull request, create issues, or write or run Playwright tests. A developer or `/fxp-full-send` takes the criteria from here.
