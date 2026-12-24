import { z } from "zod";

/**
 * Steps 1 to 5 of the new payment flow (issue #145, plan 0108, review item 10): welcome video, confirm details, tick the rules, CV information and footage. The last two are
 * the existing CV and video steps; the welcome video is done on its own (issue #179). Confirm details and the rules are stored here (D1 `player_tasks`, migration 0034), one row per registration and task, with the time; the rules row keeps
 * the rules version and the ticked rules. Pure: shared by the API, the wizard and the tests. The steps open at Proof uploaded (bank transfer) or Funds received (card).
 */
// Issue #179: the welcome video is no task any more (it plays on the unpaid Home and again here); it has no "I watched" button. Rows stored before keep the old name.
export const PLAYER_TASKS = ["confirm_details", "rules"] as const;
export type PlayerTask = typeof PLAYER_TASKS[number];

/** The portal setting with the welcome video's YouTube or Vimeo link (issue #761), set on the payment settings card. Read for players through `playerEmbedUrl`. */
export const WELCOME_VIDEO_SETTING = "welcome_video_url";
/** Issue #227: the portal setting with the "Your first week, from Jay" video's embed link (https), next to the welcome video on the payment settings card. Empty: a placeholder card. */
export const FIRST_WEEK_VIDEO_SETTING = "first_week_video_url";
/** The setting's and the field's words for a welcome video link `playerEmbedUrl` cannot read. */
export const WELCOME_VIDEO_LINK_ERROR = "This link cannot be played in the portal. Use a YouTube or Vimeo video link.";
/** Issue #761: the welcome video as a Home shows it: the embed address, and whether the signed-in person closed it. */
export type HomeWelcomeVideo = { url: string; closed: boolean };
/** The first week video: only an https link is embedded. */
export const httpsVideoUrl = (value: string | null | undefined) => {
  const text = value?.trim() ?? "";
  try { return new URL(text).protocol === "https:" ? text : null; } catch { return null; }
};

/**
 * Issue #365 (R2 §6.3): no wizard step asks for the rules any more (the Terms of Service cover them) and readiness does not need them. Acceptances stored before stay in
 * `player_tasks` and `plan_events`, untouched; the API still takes a rules tick (an older page may send one) and stores it once, with its evidence.
 * The rules the player ticked. PLACEHOLDER copy until the owner supplies the final rules (plan 0108 progress notes); change `RULES_VERSION` with the text, and a player
 * who ticked an older version keeps that record.
 */
export const RULES_VERSION = "2026-11-18-placeholder";
export const PLAYER_RULES = [
  { id: "true_information", text: "Everything I send for my CV and my profile is true and up to date." },
  { id: "own_footage", text: "The footage I send is of me, and I have the right to share it." },
  { id: "reply", text: "I reply to the FUTXPERFORM team within 48 hours when they ask me for something." },
  { id: "no_direct_contact", text: "I do not contact clubs or agents that FUTXPERFORM introduces me to outside the agreed process." },
  { id: "conduct", text: "I behave professionally with clubs, agents and the team, online and in person." },
] as const;

/** The body of POST /api/player/tasks. The rules need every rule ticked; confirm details may say what is wrong instead. */
export const playerTaskSchema = z.discriminatedUnion("task", [
  z.strictObject({ task: z.literal("confirm_details") }),
  z.strictObject({ task: z.literal("rules"), version: z.literal(RULES_VERSION), ticked: z.array(z.string().max(60)).max(PLAYER_RULES.length) })
    .refine(value => PLAYER_RULES.every(rule => value.ticked.includes(rule.id)) && value.ticked.length === PLAYER_RULES.length, { message: "Tick every rule to continue.", path: ["ticked"] }),
]);
export type PlayerTaskBody = z.infer<typeof playerTaskSchema>;

/** What the wizard needs for the two stored tasks: when each was done (null: not yet), the welcome video link and the details the player confirms. */
export type PlayerTasksView = {
  details: string | null; rules: string | null;
  videoUrl: string | null;
  confirm: { label: string; value: string }[];
  /** Issue #366: CV information and Footage are open (Proof uploaded or Funds received, with the invoice details in). Absent: open (old callers). */
  workOpen?: boolean;
  /** Issue #366: the first funds are confirmed (Funds received). Only then is the readiness "Agreement and payment" row done. Absent: not confirmed. */
  fundsReceived?: boolean;
};
