/**
 * The screen sequence of the onboarding flow: every step's screens in the order the person moves through them, and who sees them.
 * capture-staging.ts takes one full-page screenshot per frame at its role's size (Player on an iPhone 11, staff on the web);
 * index.html shows each step's frames on its step slide, and every role's frames across the whole flow on the "flow by role" slide.
 */
export type Device = "web" | "mobile";
export type Role = "closer" | "player" | "admin" | "funds_approver";

export const DEVICES: Record<Device, { label: string; viewport: { width: number; height: number }; isMobile: boolean }> = {
  web: { label: "Web", viewport: { width: 1440, height: 900 }, isMobile: false },
  // iPhone 11: 414 x 896 points at 2x, shown in an iPhone 11 frame in the deck.
  mobile: { label: "Mobile", viewport: { width: 414, height: 896 }, isMobile: true },
};

/** Tab order on the flow slide (and the lane order on the overview), and the size each role's screens are shown at. */
export const ROLES: Record<Role, { label: string; device: Device }> = {
  closer: { label: "Closer", device: "web" },
  player: { label: "Player", device: "mobile" },
  admin: { label: "Admin", device: "web" },
  funds_approver: { label: "Funds Approver", device: "web" },
};

/** One screen. `roles`: who sees it (the first decides its size). */
export type Frame = { id: string; caption: string; roles: Role[] };

export const SEQUENCE: Record<number, Frame[]> = {
  1: [
    { id: "onboard-player", caption: "Open Onboard Player", roles: ["closer"] },
    { id: "lead-search", caption: "Look the lead up (results masked)", roles: ["closer"] },
  ],
  2: [
    { id: "form-filled", caption: "Fill in the player and the offer", roles: ["closer"] },
    { id: "registered", caption: "Registration saved, awaiting payment", roles: ["closer"] },
  ],
  3: [{ id: "letter-pdf", caption: "The stored Acceptance Letter PDF", roles: ["closer"] }],
  4: [
    { id: "invite", caption: "Open the set-password link", roles: ["player"] },
    { id: "password-filled", caption: "Choose a password", roles: ["player"] },
  ],
  5: [{ id: "unpaid-home", caption: "Unpaid Home, spot held", roles: ["player"] }],
  6: [
    { id: "wizard-plan", caption: "Wizard: review the plan", roles: ["player"] },
    { id: "wizard-pay", caption: "Wizard: bank details and proof of payment", roles: ["player"] },
    { id: "wizard-review", caption: "Wizard: review and send", roles: ["player"] },
  ],
  7: [
    { id: "invoice-details", caption: "Invoice details", roles: ["player"] },
    { id: "payment-sent", caption: "Payment sent, we're verifying", roles: ["player"] },
  ],
  8: [
    { id: "approvals-queue", caption: "Approvals, Payments to check", roles: ["funds_approver"] },
    { id: "proof-review", caption: "Proof uploaded: record the payment", roles: ["funds_approver"] },
  ],
  9: [
    { id: "funds-confirm", caption: "Confirm: record and tick Funds Received", roles: ["funds_approver"] },
    { id: "funds-received", caption: "Funds received, the player is in", roles: ["funds_approver"] },
  ],
  10: [
    { id: "youre-in", caption: "You're in", roles: ["player"] },
    { id: "window-ready", caption: "Home: Window ready 40 of 100", roles: ["player"] },
  ],
  11: [
    { id: "cv-form", caption: "Build your CV", roles: ["player"] },
    { id: "cv-sent", caption: "CV sent, with the team", roles: ["player"] },
  ],
  12: [
    { id: "cv-queue", caption: "CV Review queue", roles: ["admin"] },
    { id: "cv-review", caption: "Review the answers", roles: ["admin"] },
    { id: "cv-uploaded", caption: "CV PDF uploaded, sent to the player", roles: ["admin"] },
  ],
  13: [
    { id: "cv-ready", caption: "Your CV is ready: approve it", roles: ["player"] },
    { id: "cv-approved", caption: "Home: Window ready 80 of 100", roles: ["player"] },
    { id: "highlights", caption: "Next: send photos and clips", roles: ["player"] },
  ],
};

/** The size a frame is captured and shown at: its first role's. */
export const deviceOf = (frame: Frame): Device => ROLES[frame.roles[0]].device;

export const shotPath = (step: number, index: number, frame: Frame): string =>
  `shots/${deviceOf(frame)}/${String(step).padStart(2, "0")}-${index + 1}-${frame.id}.png`;

/** Every frame of one role across the whole flow, in step order. */
export const roleFlow = (role: Role): { step: number; index: number; frame: Frame }[] =>
  Object.entries(SEQUENCE).flatMap(([step, frames]) =>
    frames.map((frame, index) => ({ step: Number(step), index, frame })).filter(entry => entry.frame.roles.includes(role)),
  );

/** The role that does a step: its first frame's first role. */
export const stepRole = (step: number): Role => SEQUENCE[step][0].roles[0];

/** Every role with a frame in a step, the step's own role first. */
export const stepRoles = (step: number): Role[] => {
  const seen = new Set<Role>();
  for (const frame of SEQUENCE[step]) for (const role of frame.roles) seen.add(role);
  return [...seen];
};

export const STEP_NUMBERS: number[] = Object.keys(SEQUENCE).map(Number);
export const STEP_COUNT = STEP_NUMBERS.length;
export const FRAME_COUNT = Object.values(SEQUENCE).reduce((sum, frames) => sum + frames.length, 0);

/** Where a frame is, by id: its step, its index in the step and the frame itself. Throws for an id that is not in SEQUENCE. */
export function locate(id: string): { step: number; index: number; frame: Frame } {
  for (const step of STEP_NUMBERS) {
    const index = SEQUENCE[step].findIndex(frame => frame.id === id);
    if (index >= 0) return { step, index, frame: SEQUENCE[step][index] };
  }
  throw new Error(`No frame "${id}" in sequence.ts`);
}
