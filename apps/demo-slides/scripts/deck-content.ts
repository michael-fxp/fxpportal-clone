/**
 * The words of the deck: one entry per step in sequence.ts. sequence-html.ts turns them, with the frames, into the overview, the flow slide and the step
 * slides of index.html. Values are small HTML snippets written here (<strong>, <code>), never user data.
 */
export type StepContent = {
  /** The card on the overview swimlane. */
  short: string;
  /** The small phase label above the title: "Step 04 of 13 · {phase}". */
  phase: string;
  title: string;
  routes: string[];
  /** The caption in the frame's title bar. */
  bar: string;
  trigger: string;
  next: string;
  /** The third card: its label, then bullets. */
  detailLabel: string;
  details: string[];
  /** One line after the cards: what the speaker notes cover. */
  edge: string;
  /** Speaker notes, one line each. */
  notes: string[];
};

export const OVERVIEW_TITLE = "Player Onboarding Workflow: Lead to CV Approved";

export const OVERVIEW_NOTES = [
  "Welcome to the FUTXPERFORM onboarding walkthrough for owner and staff training.",
  "Every screen in this deck is a full-page screenshot taken on staging while one made-up player, Mateo Demoslide, went through the real onboarding from lead to approved CV. Nothing is a mock-up.",
  "Four roles: the Closer registers the player; the Player sets a password, pays and builds the CV on a phone; the Funds Approver checks the proof and ticks Funds Received; the Admin reviews the CV.",
  "How to read it: each tile is one step and links to its slide. Desktop screens sit in a browser frame, the player portal in an iPhone 11 frame. Click any screen to open it full size and scroll the whole page.",
  "The funds step is done by the demo admin, a funds reviewer. The approver-only actions (override a short payment, approve a Custom plan, change the tolerance) belong to the funds approver and are not shown here.",
  "Where a real person would appear (GHL lead matches, other players in a list) the screenshot is masked or blurred. The player's own email is shown as an @example.test address.",
];

export const FLOW_NOTES = [
  "The same screens as the step slides, grouped by who sees them. Use the tabs to follow one role from the first screen to the last.",
  "The Closer and the Funds Approver and Admin frames are desktop screens in a browser frame; the Player frames are the portal on an iPhone 11. Click a screen to open it full size.",
];

export const STEP_CONTENT: Record<number, StepContent> = {
  1: {
    short: "Open Onboard Player",
    phase: "Lead Intake",
    title: "The closer opens Onboard Player and looks the lead up",
    routes: ["/onboarding"],
    bar: "Onboard Player &rarr; Player &rarr; Lead lookup",
    trigger: "The lead has done the strategy call. The closer opens <strong>Onboard Player</strong> and can search for the lead by name, email or WhatsApp number to fill the form.",
    next: "The form is ready to fill: from the picked lead (every field stays editable), or by hand when the lead is not found.",
    detailLabel: "Lead lookup",
    details: [
      "<strong>Name and email</strong> search the search-engine copy of the leads; <strong>WhatsApp</strong> asks GHL directly (read only).",
      "Picking a lead clears earlier values first and tags what it filled until the closer edits it.",
      "The matches on the second screen are masked: staging's leads are real people.",
      "Admins with <code>onboarding.submit</code> can onboard a player too.",
    ],
    edge: "Lead missing from the index, unmapped positions or passports, duplicate open registration.",
    notes: [
      "Step 1: the closer opens Onboard Player (/onboarding).",
      "Lead lookup is optional auto-fill. Using it links the GHL contact cleanly and brings in the application and pre-call fields.",
      "On this deck the lookup typed 'mateo' on staging; the real matches are replaced by made-up ones in the screenshot.",
      "Edge cases: a lead that is not in the hourly search index yet can be found by WhatsApp number; 'Not this lead' resets the form; a duplicate open registration for the same email is refused with the existing status.",
    ],
  },
  2: {
    short: "Fill in the offer",
    phase: "Offer Configuration",
    title: "Fill in the player and the offer, then save the registration",
    routes: ["/onboarding", "/approvals/[id]"],
    bar: "Onboard Player &rarr; every section filled &rarr; Save registration &rarr; Awaiting payment",
    trigger: "The closer fills in the player, picks the program and price from their Price Book, sets the payer, the EU home address (for VAT) and the Onboard by deadline, builds the Pathway and the Acceptance Letter fields, ticks consent and presses <strong>Save registration</strong>.",
    next: "The registration is saved as <strong>Awaiting payment</strong> with its own <code>FXP-</code> reference and locked FX rates. The letter is made and the set-password email goes to the player.",
    detailLabel: "What the form holds",
    details: [
      "<strong>Payment setup:</strong> Program and Price from the closer's Price Book, payment option, currency from the player's country, Onboard by (48 hours to a custom date, 23:59 local) and who pays.",
      "<strong>Pathway:</strong> the verbal commitment picks the letter version and builds the window staircase.",
      "<strong>Acceptance Letter:</strong> goals, regions, struggles, the route and the letter's opening.",
      "The second screen is the closer's own view of the saved registration in Approvals (read only).",
    ],
    edge: "Custom price (needs approval), under-18 parent payer, an 'Other' struggle, changing the plan before payment.",
    notes: [
      "Step 2: Onboard Player, all sections open, then the saved registration.",
      "The demo player is Mateo Demoslide, a Spanish striker on the Two Window program, paying in full in euros. Staging's GHL sync is off, so nothing reaches GHL.",
      "After saving, the closer sees the registration in Approvals, read only. Only a funds reviewer can verify proofs or record funds.",
    ],
  },
  3: {
    short: "Acceptance Letter",
    phase: "Offer Delivery",
    title: "The Acceptance Letter",
    routes: ["/approvals/[id]", "welcome-pdf /letter"],
    bar: "Registration &rarr; Open PDF &rarr; the stored Acceptance Letter",
    trigger: "A standard registration is saved by the closer (a Custom plan waits for a funds reviewer first). The letter is made by the welcome-pdf worker and stored on the registration.",
    next: "The player has an account in <strong>Invited</strong> status and a set-password email. The closer and admins open the stored letter with <strong>Open PDF</strong>.",
    detailLabel: "What the player gets",
    details: [
      "The player is emailed a set-password button; the letter itself is stored on the registration as a PDF.",
      "The letter lists the bank details for the offer currency and the payment reference; the player also reads them live in the portal payment screen.",
      "The screen is the PDF fetched from staging and drawn page by page; the player's email, the bank numbers and the director's name printed in it are covered.",
    ],
    edge: "Failed send or PDF retry, a newer letter version, WhatsApp link sync, parent payer.",
    notes: [
      "Step 3: the stored Acceptance Letter PDF (/api/approvals/[id]/letter, for an admin or the closer who onboarded the player).",
      "The email itself lands in the player's mailbox, so the deck shows the stored letter instead. The email, the bank numbers and the director's name in the PDF are covered with bars.",
    ],
  },
  4: {
    short: "Set password",
    phase: "Account Activation",
    title: "The player sets a password",
    routes: ["/accept-invite"],
    bar: "Set your password (/accept-invite?token=&bull;&bull;&bull;)",
    trigger: "The player taps <strong>Open your portal</strong> in the setup email and opens <code>/accept-invite</code> on their phone.",
    next: "The account moves from Invited to <strong>Active</strong>, a session opens and the player lands on Unpaid Home.",
    detailLabel: "Security and UX checks",
    details: [
      "The page greets the player by first name from a read-only token lookup before anything is claimed.",
      "The token is claimed once, when the password is submitted; the form always POSTs, so the password never travels in a URL.",
      "Parents follow their own invite link and land read-only on <code>/parent</code>.",
    ],
    edge: "Expired or revoked link, an already used link, an admin resending the login link.",
    notes: [
      "Step 4: /accept-invite from the setup email. The link is the one the app stored on the plan; the token is not shown.",
      "Edge cases: an expired or used link redirects with a clear message; Resend invite in Users sends a new one.",
    ],
  },
  5: {
    short: "Unpaid Home",
    phase: "Before Payment",
    title: "Unpaid Home: the spot is held",
    routes: ["/player/home"],
    bar: "Player Home &rarr; Spot held &rarr; What is waiting for you",
    trigger: "A signed-in player whose plan is Awaiting payment lands on <code>/player/home</code> inside the payment gate.",
    next: "The player taps <strong>Secure my spot</strong> and the payment wizard opens (<code>/player/home?step=onboarding</code>).",
    detailLabel: "What the player sees",
    details: [
      "<strong>Spot held:</strong> a live countdown to the offer deadline, in the player's time zone.",
      "<strong>Waiting for you inside:</strong> the locked CV and Highlights Reel, and the pathway the closer set up.",
      "<strong>Preview your portal:</strong> inert preview tabs; tapping a locked item asks for the payment.",
    ],
    edge: "Offer expired and released, the one 24-hour reopen request, 1-day, 3-day and expiry reminders.",
    notes: [
      "Step 5: Unpaid Home. The countdown runs to 23:59 Madrid time on the offer's last day.",
      "Edge cases: when the spot expires the player can ask once for a 24-hour reopen.",
    ],
  },
  6: {
    short: "Payment wizard",
    phase: "Bank Transfer",
    title: "Payment wizard: plan, bank details, proof of payment",
    routes: ["/player/home?step=onboarding"],
    bar: "Complete your payment &rarr; plan &rarr; bank details and proof &rarr; review and send",
    trigger: "The player taps <strong>Secure my spot</strong> (or follows a reminder link, which lands here).",
    next: "<strong>I have paid</strong> sends the proof and the terms tick. The plan moves to <strong>Proof uploaded</strong> and the invoice details form opens.",
    detailLabel: "Three wizard steps",
    details: [
      "<strong>Your plan:</strong> program, windows, agreed price, payment option and Request a change to my plan.",
      "<strong>Pay and upload proof:</strong> bank details in the offer currency with the <code>FXP-</code> reference, a currency switcher, SEPA or SWIFT details, copy buttons and the proof upload. Account numbers are masked in the screenshots.",
      "<strong>Review and send:</strong> the player ticks that they sent the amount with the reference and agree to the Terms of Service.",
      "A transfer that reaches Airwallex with the reference is matched automatically instead; this demo uses the manual proof path.",
    ],
    edge: "No self-serve card button, a card link from a reviewer, a rejected proof, the Split second payment.",
    notes: [
      "Step 6: the three wizard screens. The proof is a made-up transfer confirmation image.",
      "Bank details on staging are the real company accounts, so every account number and BIC is masked in the screenshots.",
    ],
  },
  7: {
    short: "Invoice details",
    phase: "Billing Gate",
    title: "Invoice details, then Payment sent",
    routes: ["/player/home"],
    bar: "Your invoice details &rarr; Payment sent, we're verifying",
    trigger: "The proof is in and no invoice details are saved yet, so the invoice form comes before anything else.",
    next: "Saving the details lifts the gate: the payment shows <strong>Payment sent, we're verifying</strong> and the player can start on the CV and footage.",
    detailLabel: "Compulsory gate",
    details: [
      "Legal name and email come prefilled; the player adds street, city, postcode and country, and confirms. There is no skip.",
      "Payment shows Verifying (the team checks within one working day) while the CV and footage steps open straight away.",
      "Staff approval of the CV and Send to editor still wait for Funds received.",
    ],
    edge: "A proof rejected while work is in progress, card-link payers meeting this at Funds received.",
    notes: [
      "Step 7: the invoice form, then Payment sent. The address is a made-up one.",
      "The Verifying state is what the funds reviewer clears in the next step.",
    ],
  },
  8: {
    short: "Check the proof",
    phase: "Funds Review",
    title: "The funds approver checks the proof",
    routes: ["/approvals", "/approvals/[id]"],
    bar: "Approvals &rarr; Payments to check &rarr; Proof &amp; Funds Received",
    trigger: "The player uploaded proof (<code>proof_uploaded</code>). A <strong>funds reviewer</strong> opens Approvals, Payments to check, and then the player's page on its Payment tab.",
    next: "The reviewer checks the bank or Shopify for the registration ID, and the form shows the method, where it was received, the amount (the locked quote) and the date (today), both editable.",
    detailLabel: "Who acts and what they check",
    details: [
      "Needs an Admin with the <strong>Funds reviewer</strong> setting (<code>funds.review</code>).",
      "The <strong>Funds approver</strong> (<code>funds.approve</code>) can also override a short payment, approve a Custom plan, adjust the amount due and set the tolerance. This demo account is a funds reviewer, so those actions are not shown.",
      "Other rows in the queue are blurred: they belong to other test players.",
    ],
    edge: "Reject or void a proof, a short payment over the tolerance, a Revolut conversion task.",
    notes: [
      "Step 8: Approvals, Payments to check, then the player's Payment tab in the Proof uploaded state.",
      "The record form is pre-filled with the locked quote and today's date. A short payment over the tolerance only records; the approver then overrides it on Payment tasks.",
    ],
  },
  9: {
    short: "Funds received",
    phase: "Funds Confirmation",
    title: "Funds Received: record the payment and let the player in",
    routes: ["/approvals/[id]"],
    bar: "Funds Received &rarr; confirm &rarr; Saved, the player is in",
    trigger: "The reviewer presses <strong>Funds Received</strong>. A confirm names what will happen: record the amount and tick Funds Received.",
    next: "The payment is recorded and the status is <strong>Funds received</strong>. The player gets <strong>You're in</strong> and the Welcome Pack, and CV approval unlocks.",
    detailLabel: "What one press does",
    details: [
      "One button records the payment and, when the total covers what is due (exactly or within the tolerance), ticks Funds Received.",
      "The header shows <strong>Paid in full</strong> and a green next action: nothing left to do here.",
      "The Window ready score gains 40 points for agreement and payment.",
    ],
    edge: "A short payment only records; a Split plan's second payment; Void a payment.",
    notes: [
      "Step 9: the confirm modal and the saved result.",
      "The Welcome Pack is attached on this step. Linking the player to a GHL contact is skipped on staging, where GHL is read only.",
    ],
  },
  10: {
    short: "You're in",
    phase: "Confirmed Start",
    title: "You're in",
    routes: ["/player/home?step=onboarding", "/player/home"],
    bar: "You're in &rarr; Home with the Window ready score",
    trigger: "Funds are received and the player opens <code>/player/home</code>: it opens the <strong>You're in</strong> screen once.",
    next: "The player moves through the Welcome video and the details check to Home, with Window ready at <strong>40 of 100</strong>.",
    detailLabel: "What unlocks",
    details: [
      "A celebration card with the program, the amount paid, the reference and the next two business days.",
      "Home shows the Window ready ring: 40 for payment, then 20 each for details, CV and highlights video, and the Onboard by countdown.",
      "At 100 of 100 the profile goes live to clubs.",
    ],
    edge: "Split plans show a second payment card; an overdue second payment locks the portal.",
    notes: [
      "Step 10: You're in, then Home at 40 of 100.",
      "The Window ready ring is the player's checklist for the rest of onboarding.",
    ],
  },
  11: {
    short: "Build the CV",
    phase: "Player Profile",
    title: "The player builds the CV and sends it",
    routes: ["/player/home?step=cv"],
    bar: "Build your CV &rarr; Send to team &rarr; With the team",
    trigger: "The player confirms their details and fills in the FUTXPERFORM CV form on the phone.",
    next: "<strong>Send to team</strong> puts the CV in CV Review as <strong>For Review</strong>. The player sees <strong>With the team</strong>.",
    detailLabel: "The CV form",
    details: [
      "Name, positions, passports and contact come prefilled from the registration; the photo, birth place, height, weight, foot, a club, a language and About me are required.",
      "Answers save as the player types, so the form can be finished later on any device.",
      "The CV photo is reused as photo 1 of the highlights video.",
    ],
    edge: "Changes requested by the team, the height flag check, regenerating the CV when the video is approved.",
    notes: [
      "Step 11: the full CV form as one tall screen, then the With the team state.",
      "The photo is a made-up illustration, not a real person.",
    ],
  },
  12: {
    short: "Review the CV",
    phase: "CV Review",
    title: "The admin reviews the CV answers and uploads the CV PDF",
    routes: ["/cv-review", "/cv-review/[id]"],
    bar: "CV Review &rarr; Mateo Demoslide &rarr; Upload PDF",
    trigger: "The CV lands in <strong>CV Review</strong> as For Review. An admin (or Creatives staff) opens it.",
    next: "The admin makes the PDF in the CV Generator, uploads it, and the CV is <strong>sent to the player</strong> for an optional check. The player is told in the portal and by email.",
    detailLabel: "What the admin sees",
    details: [
      "The player's answers, the steps (CV submitted, Accuracy check, Player review, Approved) and the history of the CV.",
      "The CV Generator link carries the answers in its URL: it is shortened on the screenshot, and the generator is never opened here.",
      "The PDF on this slide is a made-up one-page CV.",
    ],
    edge: "Request changes, replace an approved CV.",
    notes: [
      "Step 12: the CV Review queue (other players blurred), the review page and the upload.",
      "Approval of a CV waits for Funds received. After the upload the player has the last look.",
    ],
  },
  13: {
    short: "Approve the CV",
    phase: "CV Approved",
    title: "The player approves the CV, then sends footage",
    routes: ["/player/home?step=cv", "/player/home?step=video"],
    bar: "Your CV is ready &rarr; Home 80 of 100 &rarr; Your highlights",
    trigger: "The player opens <code>/player/home?step=cv</code>, looks at the CV and presses <strong>Approve</strong>.",
    next: "The CV is <strong>Approved</strong> and Window ready goes to <strong>80 of 100</strong>. The last step is the highlights video: photos and clips, an editor makes the video and the player approves it.",
    detailLabel: "What is left",
    details: [
      "20 points for the highlights video take the player to 100 of 100.",
      "The player sends 2 or 3 photos and 1 to 10 clips (at least 2:00 in total, files or YouTube links).",
      "The editor and the video approval are not part of this deck.",
    ],
    edge: "The player asks for a change on the CV instead of approving it.",
    notes: [
      "Step 13: the player approves the CV; Home shows 80 of 100; the footage step is the next screen.",
      "The deck stops here: the highlights video needs an editor and real footage.",
    ],
  },
};
