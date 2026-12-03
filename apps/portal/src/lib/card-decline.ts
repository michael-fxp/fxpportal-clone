/**
 * Issue #361 (R2 §3, open question 1): a card request is declined with one reason from this fixed list. The player reads only the reason's written sentence, in the email, the
 * notification and on the payment screen. The admin's note is for the team: it goes to the plan's event log and is never sent to the player.
 */
export const CARD_DECLINE_REASONS = [
  { value: "bank_declined", label: "The bank declined the card", sentence: "Your bank declined the card. Please pay by bank transfer." },
  { value: "card_unavailable", label: "Card payment is not available for this plan", sentence: "Card payment is not available for your program. Please pay by bank transfer." },
  { value: "amount_over_limit", label: "The amount is over the card limit", sentence: "The amount is over the limit we can take by card. Please pay by bank transfer." },
  { value: "country_unavailable", label: "Card payment is not available in the player's country", sentence: "Card payment is not available in your country. Please pay by bank transfer." },
] as const;
export type CardDeclineReason = typeof CARD_DECLINE_REASONS[number]["value"];
export const CARD_DECLINE_REASON_VALUES = CARD_DECLINE_REASONS.map(reason => reason.value) as [CardDeclineReason, ...CardDeclineReason[]];
/** The sentence the player reads for a reason. */
export const cardDeclineSentence = (reason: CardDeclineReason) => CARD_DECLINE_REASONS.find(item => item.value === reason)!.sentence;
/** The longest team note on a decline. */
export const CARD_DECLINE_NOTE_MAX = 1000;
