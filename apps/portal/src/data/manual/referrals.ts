import type { Manual } from "./types";

/**
 * User Manual, Referrals (issue #797): how an admin reads the Referrals page and records what was paid or used. Text is ASD-STE100. Update this file when the page or the reward rules of
 * `lib/referral-rewards.ts` change.
 */
export const referralsManual: Manual = {
  id: "referrals",
  title: "Referrals",
  summary: "Who referred whom, what the referrer earned, and how to record cash, credit and removals. The portal never moves money.",
  lastChecked: "26 Dec 2026",
  sections: [
    {
      title: "Overview: how a player earns a reward",
      lines: [
        "An Active or Completed player has a personal link. A friend applies through this link.",
        "The referrer earns a reward when the friend pays in full. One Window gives €100. Two Window gives €150.",
        "An Active player earns cash. A Completed player earns credit for their next window.",
        "The reward of a paused player is held until the player is Active or Completed.",
        "Five friends who apply and pay in 90 days give a bonus. For cash, the bonus is €200.",
        "For credit, the bonus is a free next window. It takes the place of the credit of these five friends.",
        "Credit and a free window end after 12 months. Cash does not end.",
        "Only admins can open the Referrals page.",
      ],
    },
    {
      title: "Admin: find a referral",
      lines: [
        "Go to Referrals in the sidebar. The newest application is first.",
        "Each row shows the referrer, the friend, the window, the paid date, the payee, the amount and the status.",
        "The payee is the person who gets the reward. For a player under 18, this is the parent.",
        "Use the search to find a referrer or a friend. Use the filter to see one group, for example To confirm.",
        "A filter checks up to 50 referrers. If there are more, a message says so. Search for a name to find the others.",
        "Click Not counted to see the applications that give no reward. Each one shows the reason.",
        "Click Open to see one referrer, with the totals, the friends, the bonus and the history.",
        "Player Detail also shows who referred a player. Click Open in Referrals there.",
      ],
    },
    {
      title: "Admin: record cash that you paid",
      lines: [
        "Pay the person outside the portal first. The portal does not send money.",
        "Open the referrer. Find the friend. Click the Mark paid button, which shows the amount.",
        "Read the person and the amount. Click Mark as paid.",
        "If two parents have an account, the portal shows both names. It does not record which parent got the cash.",
        "The bonus has its own button in the card Now.",
      ],
    },
    {
      title: "Admin: record used credit or a free window",
      lines: [
        "Take the credit off the player's invoice first.",
        "Open the referrer. Click Mark credit used.",
        "Enter the amount that you took off. This can be a part of the credit. Click the button to confirm.",
        "The price that the player sees no longer includes the used credit.",
        "For a free window, click Mark window used. The window shows what the player pays for it.",
      ],
    },
    {
      title: "Admin: record a paid upgrade",
      lines: [
        "Do this when a friend with One Window paid the full upgrade to Two Window.",
        "Open the referrer. Open the menu on the friend's row. Click Record paid upgrade.",
        "Enter the amount and the date. Click Record upgrade.",
        "The referrer earns €50 more, one time only.",
      ],
    },
    {
      title: "Admin: confirm or remove a reward",
      lines: [
        "To confirm means that one person applied and a person with a different email paid. They only share a contact, as families do.",
        "The row shows both people: Applied and Paid. Compare them.",
        "Click Confirm if the payment is for the friend who applied. If not, remove the reward.",
        "To remove a reward, open the menu on the friend's row. Click Remove reward.",
        "The window shows what the removal takes away, what changes and what stays. Read it. Then write the reason.",
        "An open free window can stay but cost more. The window then shows both prices.",
        "Remove a reward when the friend gets a refund. The portal does not see a refund itself.",
        "A removed reward no longer counts towards the five friends. An unpaid bonus or a free window can go away.",
        "A reward that was already paid or used stays in the history. The portal takes nothing back.",
        "You cannot undo a removal.",
      ],
    },
    {
      title: "Admin: correct a mistake",
      lines: [
        "The card History shows each change, the admin who made it and the time.",
        "Click Undo to undo a payment, used credit, a used window or an upgrade. The history keeps both records.",
        "When the rewards changed after you opened the page, the portal records nothing. It shows the new amounts. Check them and try again.",
      ],
    },
  ],
};
