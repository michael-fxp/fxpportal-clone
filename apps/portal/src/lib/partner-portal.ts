/** Issue #268: the words of the partner portal (/partner). Pure, shared by the page and its tests. */
export const PARTNER_COPY = {
  title: "Welcome",
  intro: "This is your FUTXPERFORM partner portal.",
  playersTitle: "My players",
  playersSoon: "Coming soon: the players assigned to you, each with their CV and highlight video.",
  opportunitiesTitle: "Opportunities",
  opportunitiesSoon: "Coming soon: a form to send us an opportunity at a club you work with.",
  support: "Questions? Contact the FUTXPERFORM team.",
  signOut: "Sign out",
} as const;

/** The partner invitation email (sent through the one player-invite mailer, `issueInvitation`). The link lasts 7 days, as a staff invitation. */
export const PARTNER_INVITE_HOURS = 7 * 24;
export const PARTNER_INVITE_SUBJECT = "Your FUTXPERFORM partner login";
export const PARTNER_INVITE_INTRO = "FUTXPERFORM has made you a partner login. Choose your own password to open your partner portal.";
export const PARTNER_INVITE_PREHEADER = "Set your password to open your FUTXPERFORM partner portal.";
