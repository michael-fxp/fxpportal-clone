/**
 * The LOCAL screen sequence, for capture.ts (`pnpm run capture`): the seeded fictional players on a local dev server, 12 steps, shots written to
 * shots-local/ (ignored by git). It is a developer's tool for checking the flow on a laptop; the deck's own screens come from staging
 * (sequence.ts and capture-staging.ts) and nothing here reaches index.html.
 */
import type { Device } from "./sequence";
export { DEVICES } from "./sequence";
export type { Device } from "./sequence";
export type Role = "player" | "closer" | "admin" | "editor" | "system";

/** Tab order on the flow slide, and the size each role's screens are shown at. */
export const ROLES: Record<Role, { label: string; device: Device }> = {
  player: { label: "Player", device: "mobile" },
  closer: { label: "Closer", device: "web" },
  admin: { label: "Admin", device: "web" },
  editor: { label: "Editor", device: "web" },
  system: { label: "System", device: "web" },
};

/** One screen. `roles`: who sees it (the first decides its size). */
export type Frame = { id: string; caption: string; roles: Role[] };

export const SEQUENCE: Record<number, Frame[]> = {
  1: [
    { id: "onboard-player", caption: "Open Onboard Player", roles: ["closer"] },
    { id: "lead-search", caption: "Search the lead", roles: ["closer"] },
  ],
  2: [
    { id: "sections", caption: "Form sections", roles: ["closer"] },
    { id: "setup", caption: "Expand all, payment setup", roles: ["closer"] },
  ],
  3: [
    { id: "letter-email", caption: "Acceptance Letter email", roles: ["system"] },
    { id: "letter-pdf", caption: "Attached letter PDF", roles: ["system"] },
  ],
  4: [
    { id: "invite", caption: "Open the set-password link", roles: ["player"] },
    { id: "password-filled", caption: "Choose a password", roles: ["player"] },
  ],
  5: [{ id: "unpaid-home", caption: "Unpaid Home, spot held", roles: ["player"] }],
  6: [
    { id: "wizard-plan", caption: "Wizard: review the plan", roles: ["player"] },
    { id: "wizard-pay", caption: "Wizard: bank transfer details", roles: ["player"] },
  ],
  7: [{ id: "proof-sent", caption: "Deposit matched, invoice details", roles: ["player"] }],
  8: [
    { id: "approvals", caption: "Approvals, Potential VAT queue", roles: ["admin"] },
    { id: "funds-received", caption: "Funds received from Airwallex", roles: ["admin"] },
  ],
  9: [{ id: "youre-in", caption: "You're in", roles: ["player"] }],
  10: [
    { id: "cv-queue", caption: "CV review queue", roles: ["admin"] },
    { id: "cv-review", caption: "Review the CV", roles: ["admin"] },
  ],
  11: [{ id: "video-boards", caption: "Highlight video board", roles: ["admin", "editor"] }],
  12: [
    { id: "live-home", caption: "Live Home", roles: ["player"] },
    { id: "market", caption: "Market", roles: ["player"] },
    { id: "opportunities", caption: "Opportunities", roles: ["player"] },
  ],
};

/** The size a frame is captured and shown at: its first role's. */
export const deviceOf = (frame: Frame): Device => ROLES[frame.roles[0]].device;

export const shotPath = (step: number, index: number, frame: Frame): string =>
  `shots-local/${deviceOf(frame)}/${String(step).padStart(2, "0")}-${index + 1}-${frame.id}.png`;

/** Every frame of one role across the whole flow, in step order. */
export const roleFlow = (role: Role): { step: number; index: number; frame: Frame }[] =>
  Object.entries(SEQUENCE).flatMap(([step, frames]) =>
    frames.map((frame, index) => ({ step: Number(step), index, frame })).filter(entry => entry.frame.roles.includes(role)),
  );

export const FRAME_COUNT = Object.values(SEQUENCE).reduce((sum, frames) => sum + frames.length, 0);
