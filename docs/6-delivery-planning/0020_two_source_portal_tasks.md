# Goal: Two-Source Portal Implementation Tasks

Reconcile [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0) and the [Portal Base blueprint](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0) into a delivery checklist for the **new portal**.

1. Inspect `apps/portal` and its current data model, routes, and shared design system. Compare both sources with the implemented portal; treat legacy demos, seeded values, and demo-only behavior as non-authoritative.
2. Save the complete task checklist in **one Markdown file** under `docs/6-delivery-planning`, using the next available numbered filename. Keep all task groups and subtasks in that file; do not split them across files. Group the work into numbered tasks with stable IDs and smaller checkable subtasks. For each, cite source document and section, state dependencies, and define observable, testable acceptance criteria. Preserve the blueprint’s separate onboarding/asset, player progress, program, and payment/access statuses and gates.
3. Mark a task `[x] Complete` only when its portal implementation and relevant verification provide evidence for every acceptance criterion. Otherwise use `[ ] Pending`, `[ ] Partial`, or `[ ] Blocked`, with a brief evidence note and remaining gap. Update indicators and evidence as work is completed.
4. Distinguish locally implemented and verified behavior from production-verified behavior wherever external services, configuration, deployment, or live data matter. Mockups, plans, and documentation alone do not prove completion.
5. Surface conflicting requirements and missing policy decisions as explicit blockers or decision items; do not silently choose behavior where approval, payment, invoicing, access, retention, notifications, or source of truth is unclear.

Update that same Markdown file as implementation proceeds, preserving task IDs and completion evidence. This goal covers planning and tracking only; it does not itself implement portal features or create issue-tracker tickets.
