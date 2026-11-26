---
name: fxp-idea-to-prd
description: Turn a business owner's idea into a PRD with Mermaid diagrams in one HTML file that opens in a browser and saves to PDF with the diagrams drawn. Interview them with multiple-choice questions (4 options, recommended first, plus a typed answer). Use only when someone says "fxp-idea-to-prd", "idea to PRD", or asks for a PRD. Do not use for specs or ordinary requests to build something.
---

# Idea to PRD

The user is a business owner, not a developer. Everything you show them, questions and the PRD, uses plain words and short sentences. No technical words (API, endpoint, database, schema, status code). If a technical term cannot be avoided, explain it in brackets the first time.

## 0. Prepare

- Read the repo, `docs/` and existing PRDs in `docs/prd/` before asking anything, so you never ask what the code or specs already answer.
- If an existing PRD already covers this idea, ask in plain text whether to update it or start a new one. This does not count toward the 10 questions.

## 1. Get the idea

- If the user already described the idea, skip this step.
- Otherwise ask in plain text (not AskUserQuestion): "Tell me the idea in your own words: who is it for, and what problem does it solve?"
- If the idea is too vague to summarise, the first question offers 4 possible readings of it, the most likely first. Settle the core idea before asking details. This question counts toward the 10.

## 2. Interview

- Ask ONE question at a time with AskUserQuestion. Start the question with progress, for example "Question 3 of up to 10:".
- Question text is 20 words or fewer, not counting the progress prefix. Option labels are 5 words or fewer, not counting "(Recommended)".
- Every question has exactly 4 options. The first is your recommendation, with "(Recommended)" at the end of its label. Each description says in one sentence what it means for the people affected.
- Use multiSelect when more than one answer can be true (for example "Who is it for?"). In those, every recommended option gets "(Recommended)" and goes first.
- If fewer than 4 real options exist, add realistic variants such as "Later, not in the first version". Never add filler.
- The tool adds "Other" by itself. That is the fifth choice, where the user types their own answer. Never add an "Other" option yourself.
- When the user types an answer, repeat it back in one sentence. If it is unclear, ask one follow-up.
- If an answer conflicts with an earlier answer or with how the product works today, say so in one plain sentence and ask a question to settle it. Never pick silently.
- Decide technical details yourself. Ask only about who, what, why, rules, priority and success. Exception: if a technical choice affects cost, privacy or what users see, ask it in business terms (for example "Should clubs see players' phone numbers?").
- Ask at most 10 questions, follow-ups included. Stop sooner when there are no gaps. Gaps left after 10 go to Open questions.
- If the user asks to stop, write the PRD now and put the unasked questions in Open questions with recommended answers.

## 3. Write the PRD

Write one file: `docs/prd/YYYY-MM-DD-<slug>.html`. It must open by double-click in any browser and print to PDF (File > Print > Save as PDF) with every diagram drawn.

- Get the date with `date +%F`. The slug is 3 to 6 lowercase words from the idea's name, joined with hyphens.
- Create `docs/prd/` if it is missing. If the file name exists, add `-2`.
- Do not create any other file. No separate CSS, JS, images or Markdown copy.

### HTML file

- One self-contained page: `<!doctype html>`, `<meta charset="utf-8">`, a `<title>` with the PRD name, and all CSS in one `<style>` tag.
- Plain, readable layout: system font, max width about 800px, headings per section, simple tables for lists of rules.
- Each diagram goes in `<pre class="mermaid">…</pre>`, with `<`, `>` and `&` escaped as `&lt;`, `&gt;`, `&amp;`.
- At the end of `<body>` load Mermaid once, pinned: `<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"; mermaid.initialize({ startOnLoad: true, theme: "neutral" });</script>`.
- Print styles in `@media print`: white background, `pre.mermaid, svg { break-inside: avoid; max-width: 100%; }`, `h2 { break-after: avoid; }`, so each diagram stays on one PDF page.
- If `mmdc` is installed, render each diagram to SVG and paste the SVG inline instead of `<pre class="mermaid">`, then drop the script. The file then works offline and in any PDF tool.
- To change an existing PRD, edit that HTML file in place and add new, dated entries to its Decisions log.

Aim for 2 to 3 pages. Prefer bullet points to paragraphs. Sections, in this order:

1. Summary (3 lines)
2. Problem and who has it
3. Goals and non-goals
4. Open questions: each with a recommended answer and who decides, so the owner can reply "yes to all"
5. User journey: Mermaid `flowchart TD`
6. Screens or steps
7. Rules and "what if" situations
8. Status changes: Mermaid `stateDiagram-v2`
9. Who does what: Mermaid `sequenceDiagram`
10. How we know it worked
11. Decisions log: every question, the answer chosen, and whether it was the recommendation

If a diagram adds nothing, write "Not needed" and one reason instead.

### Diagrams

- Above each diagram, write one sentence saying what it shows. The text must make sense without the diagram, because some viewers do not render Mermaid.
- Use simple node IDs with quoted labels: `A["Player uploads CV"]`. Never use `end` as an ID. In flowcharts, always quote labels and arrow text (`A -->|"yes"| B`). No semicolons, HTML or `<br>` in labels.
- In sequence and state diagrams, message and transition text stays unquoted. Keep the one colon before the text, with no other colons or semicolons inside it, and never the bare word `end`.
- Sequence diagrams: `participant P as Player`.
- State diagrams: `state "Waiting for review" as Waiting`.
- At most 12 nodes per diagram. Re-read every block for syntax errors before handing back. If `mmdc` is installed, run it on each block (it is also the renderer above) with input and output in `$TMPDIR`, outside the repo, and delete them afterwards.

## 4. Hand back

Hand back only the single HTML file. Reply with:

- the file path and a 3-line summary;
- "Double-click the file to open it. To get a PDF, choose File > Print > Save as PDF. The diagrams are included.";
- "The file is saved on this computer but not shared yet. Say the word and I will share it with the team.";
  if they agree, commit only that file on a new branch, open a pull request, and give them the link. Nothing else;
- "Please read the summary, the goals and the open questions. Tell me anything that is wrong and I will update the file."

Otherwise do not create issues, PDFs, branches or commits.

When the owner replies:

- When they answer open questions ("yes to all", or their own answer), move each answered question from Open questions to the Decisions log, dated and marked "accepted recommendation" or "changed: <their answer>". Update the sections it affects, then say what changed in 1 or 2 lines.
- If the PRD is already shared (find its branch with `git log --all -- <file>`), commit updates to that branch and pull request, and reply with the same link.
- If sharing is blocked by a check failure unrelated to the PRD, do not bypass or fix it. Tell the owner in plain words that it could not be shared yet, and why.
