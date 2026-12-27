/**
 * Issue #824: what every entry to the Shortlist form calls it, and why the player fills it in. Clubs do not read the answers in the portal: the team uses them.
 * No imports here: `player-wizard.ts` reads the name while it loads, and `shortlist.ts` imports `player-wizard.ts` through `readiness.ts`.
 */
export const SHORTLIST_FORM_NAME = "Shortlist form";
export const SHORTLIST_WHY = "We use these answers when we put you forward to clubs, so they can say yes faster. It takes about 5 minutes. You fill it in once and can update it later.";
