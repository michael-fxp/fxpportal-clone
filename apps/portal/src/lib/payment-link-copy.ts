// Issue #660: the /pay page's words in a module with no imports, so the page's client form (pay-form.tsx) does not load ./payment-link.ts and its whole import graph.
/** The only words a player gets for a link that does not work. */
export const PAYMENT_LINK_INVALID = "This link is no longer valid. Ask the Fut x Perform team for a new one.";
export const PAYMENT_LINK_TOO_MANY = "Too many attempts. Try again later.";
