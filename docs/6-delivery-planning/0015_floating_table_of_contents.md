# Goal: Floating table of contents

Turn the table of contents in `apps/shared/design-system/preview/index.html` into a floating island on the left side of the component brochure.

- Keep it visible while scrolling, with a rounded surface, subtle border/shadow, and clear separation from page content.
- Preserve section links; highlight the current section and scroll its link into view within the island.
- Reserve space on desktop so the island never covers examples. Allow internal scrolling for long contents.
- Collapse into a compact, accessible menu on smaller screens; support keyboard navigation, visible focus, and reduced motion.
- Reuse shared components and theme tokens; support light and dark modes.

**Done when:** Every section remains reachable, active-section tracking works, and the floating contents never overlaps or clips brochure content across desktop and mobile.
