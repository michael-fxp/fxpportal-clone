import { NOTICE_DAYS, addDays, secondDueOn } from "./payment-plan";
import type { SecondDueInput } from "./payment-plan";
import { PROGRAM_PAUSE_DAYS } from "./opportunities";

/** With no finished video and no date (a letter from before issue #908), staff are asked to agree one this many days after the first funds. */
const SECOND_DATE_TASK_DAYS = 42;

export type SecondFacts = {
  /** `dueInput(plan)`: the stored date and the first funds. */
  due: SecondDueInput;
  /** A 2-payment Split with no instalment schedule. A Custom plan keeps its visible card and its reminders: a hold, a pause or the switch does not stop them. */
  plain: boolean;
  /** The instalment is recorded in full. */
  paid: boolean;
  partPaid: boolean;
  proof: "none" | "waiting" | "rejected";
  /** This plan's highlight video is approved, which opens the card. It never moves the due date (issue #908). */
  videoDone: boolean;
  /** A funds reviewer set the date. */
  dateSet: boolean;
  remindersOff: boolean;
  /** Issue #762: the player chose to pay early ("Pay the rest now" on Home). It shows the card; reminders and tasks do not read it. */
  payEarly: boolean;
  /** An agreed hold or a paused player. */
  held: boolean;
  /** The day of the latest second-payment email of any kind. */
  lastSentOn: string | null;
  /** The player's day (YYYY-MM-DD). */
  today: string;
};

export type SecondNow = {
  dueOn: string | null;
  /** The "Second payment" card shows to the player and the parent. */
  card: boolean;
  /** FXP asks for the payment: the approved video, a date staff set, or the last 7 days before the due date. Opens the card, and a deposit for it is not early. */
  requested: boolean;
  /** The payer reminder to send now. */
  reminder: "second_7d" | "second_1d" | null;
  /** Staff should agree a date with the payer: this plan has none. */
  needsDate: boolean;
  /**
   * No reminder may reach the payer while this holds, on any day or channel: the payment is recorded, a proof waits, or (a plain Split) the reminders are off, the player is on
   * hold or paused, or the program is paused. The one-email-a-day limit is not part of it.
   */
  stopped: boolean;
};

/**
 * Issue #758: what is true now about a second payment (or a Custom plan's instalment now payable). The payment screen, the job and the staff review all read this, so the
 * rules live here only. Issue #908: the reminders count to the due date alone (7 days and 1 day before it).
 */
export function secondPaymentNow(facts: SecondFacts): SecondNow {
  const { due, plain, paid, proof, today } = facts;
  const dueOn = secondDueOn(due);
  const requested = (plain && (facts.videoDone || facts.dateSet)) || (!!dueOn && today >= addDays(dueOn, -NOTICE_DAYS));
  const card = !plain || paid || requested || facts.payEarly || facts.partPaid || proof !== "none";
  if (paid) return { dueOn, card, requested, reminder: null, needsDate: false, stopped: true };

  const programPaused = !!dueOn && today >= addDays(dueOn, PROGRAM_PAUSE_DAYS);
  const stopped = proof === "waiting" || (plain && (facts.remindersOff || facts.held || programPaused));
  let reminder: SecondNow["reminder"] = null;
  if (dueOn && !stopped && !(plain && facts.lastSentOn === today)) {
    if (today >= addDays(dueOn, -NOTICE_DAYS) && today < addDays(dueOn, -1)) reminder = "second_7d";
    if (today === addDays(dueOn, -1)) reminder = "second_1d";
  }
  const needsDate = plain && !dueOn && !!due.firstFundsOn && !facts.videoDone && today >= addDays(due.firstFundsOn, SECOND_DATE_TASK_DAYS);
  return { dueOn, card, requested, reminder, needsDate, stopped };
}
