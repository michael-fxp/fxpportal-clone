import assert from "node:assert/strict";
import test from "node:test";
import { STAFF_HUB_KEYS } from "../src/lib/hubs";
import { ACTIONS, PERMISSIONS, can } from "../src/lib/permissions";
import type { Action, PermissionUser } from "../src/lib/permissions";
import { buildNav } from "../src/lib/nav";

/** Issue #274: everyone the permissions table is checked against. The settings are switched on for people the role does not allow, to show a setting never widens a role. */
const PEOPLE = {
  admin: { role: "admin" },
  approver: { role: "admin", isPlayerApprover: true },
  fundsReviewer: { role: "admin", fundsReviewer: true },
  vatReviewer: { role: "admin", vatReviewer: true },
  fundsApprover: { role: "admin", fundsReviewer: true, fundsApprover: true },
  staffAdministration: { role: "staff", hubs: ["administration"] },
  staffRecruitment: { role: "staff", hubs: ["recruitment"] },
  staffCreatives: { role: "staff", hubs: ["creatives"] },
  staffHighlight: { role: "staff", hubs: ["highlight_editors"] },
  staffAllHubs: { role: "staff", hubs: [...STAFF_HUB_KEYS] },
  staffAllSettings: { role: "staff", hubs: [...STAFF_HUB_KEYS, "closers"], isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
  closer: { role: "closer", hubs: ["closers"] },
  closerAllSettings: { role: "closer", hubs: ["closers", ...STAFF_HUB_KEYS], isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
  player: { role: "player", hubs: [] },
  playerAllSettings: { role: "player", hubs: [...STAFF_HUB_KEYS], isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
  parent: { role: "parent", hubs: [] },
  partner: { role: "partner", hubs: [] },
  partnerAllSettings: { role: "partner", hubs: [...STAFF_HUB_KEYS, "closers"], isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
  unknownRole: { role: "coach", hubs: [...STAFF_HUB_KEYS], isPlayerApprover: true, fundsReviewer: true, vatReviewer: true, fundsApprover: true },
} satisfies Record<string, PermissionUser>;
type Person = keyof typeof PEOPLE;

const ADMINS: Person[] = ["admin", "approver", "fundsReviewer", "vatReviewer", "fundsApprover"];
const STAFF: Person[] = ["staffAdministration", "staffRecruitment", "staffCreatives", "staffHighlight", "staffAllHubs", "staffAllSettings"];
const CLOSERS: Person[] = ["closer", "closerAllSettings"];
const withHub = (hub: "recruitment" | "creatives" | "highlight_editors"): Person[] =>
  [{ recruitment: "staffRecruitment", creatives: "staffCreatives", highlight_editors: "staffHighlight" }[hub] as Person, "staffAllHubs", "staffAllSettings"];

/** Who may do each action. Written out on its own (not read from the module), so a change to the module has to change this table too. */
const EXPECTED: Record<Action, Person[]> = {
  "team.home": [...ADMINS, ...STAFF],
  "assets.view": [...ADMINS, ...withHub("creatives")],
  "requests.view": ADMINS,
  "dashboard.admin": ADMINS,
  "players.list": ADMINS,
  "players.detail": [...ADMINS, "staffRecruitment", "staffCreatives", "staffAllHubs", "staffAllSettings"],
  "players.stage": [...ADMINS, ...withHub("recruitment")],
  "players.market": [...ADMINS, ...withHub("creatives")],
  "players.windows": ADMINS,
  "players.nextWindow": ADMINS,
  "referrals.manage": ADMINS,
  "opportunities.manage": [...ADMINS, ...withHub("recruitment")],
  "checkins.manage": [...ADMINS, ...withHub("recruitment")],
  "cv.review": [...ADMINS, ...withHub("creatives")],
  "cv.generatorLink": ADMINS,
  "cv.playerApproval": ADMINS,
  "onboarding.submit": [...ADMINS, ...CLOSERS],
  "closers.dashboard": [...ADMINS, ...CLOSERS],
  "registrations.all": ADMINS,
  "registrations.own": CLOSERS,
  "plans.change": [...ADMINS, ...CLOSERS],
  "approvals.decide": ["approver"],
  "approvals.sendPaymentLink": ADMINS,
  "approvals.goalsReview": ADMINS,
  "approvals.loginLink": ADMINS,
  "funds.review": ["fundsReviewer", "fundsApprover"],
  "funds.approve": ["fundsApprover"],
  "vat.review": ["vatReviewer"],
  "vat.queue": ADMINS,
  "priceBook.manage": ADMINS,
  "windowDates.manage": ADMINS,
  "results.manage": ADMINS,
  "lineLibrary.manage": ADMINS,
  "welcomePack.manage": ADMINS,
  "videos.manage": ADMINS,
  "videos.edit": [...ADMINS, ...withHub("highlight_editors")],
  "messages.inbox": [...ADMINS, ...STAFF],
  "messages.announce": ADMINS,
  "messages.groups": ADMINS,
  "notifications.view": [...ADMINS, ...withHub("highlight_editors"), ...withHub("recruitment"), "player", "playerAllSettings", ...CLOSERS],
  "partners.manage": ADMINS,
  "users.manage": ADMINS,
  "activity.view": ADMINS,
  "flags.manage": ADMINS,
  "apiDocs.view": ADMINS,
  "privacy.requests": ADMINS,
  "manual.view": ADMINS,
  "search.admin": ADMINS,
  "staging.credentials": ADMINS,
  "cvAi.manage": ADMINS,
  "opportunityVideo.manage": ADMINS,
  "ghlSync.manage": ADMINS,
  "player.self": ["player", "playerAllSettings"],
  "parent.self": ["parent"],
  "partner.self": ["partner", "partnerAllSettings"],
};

test("issue #274: the expected table lists every action of the module, and nothing else", () => {
  assert.deepEqual([...ACTIONS].sort(), Object.keys(EXPECTED).sort());
  for (const action of ACTIONS) assert.ok(PERMISSIONS[action].label.trim(), `${action} has a label for the PR table`);
});

test("issue #268: a partner may do partner.self and nothing else, whatever hubs or settings it carries", () => {
  for (const person of ["partner", "partnerAllSettings"] as const) {
    assert.deepEqual(ACTIONS.filter(action => can(PEOPLE[person], action)), ["partner.self"], person);
  }
});

for (const action of Object.keys(EXPECTED) as Action[]) {
  test(`issue #274: ${action} is allowed for its people and refused for everyone else`, () => {
    for (const person of Object.keys(PEOPLE) as Person[]) {
      assert.equal(can(PEOPLE[person], action), EXPECTED[action].includes(person), `${action} for ${person}`);
    }
    assert.equal(can(null, action), false, `${action} signed out`);
    assert.equal(can(undefined, action), false, `${action} signed out`);
  });
}

test("issue #274: the sidebar shows an item only when can() allows its page", () => {
  const items = (user: PermissionUser & { hubs: readonly string[] }) => buildNav(user).flatMap(group => group.items);
  const pages: Record<string, Action> = {
    "/players": "players.list", "/cv-review": "cv.review", "/video": "videos.manage", "/video/editing": "videos.edit", "/opportunities": "opportunities.manage", "/opportunity-bank": "opportunities.manage",
    "/results": "results.manage", "/window-dates": "windowDates.manage", "/line-library": "lineLibrary.manage", "/users": "users.manage", "/price-book": "priceBook.manage",
    "/activity": "activity.view", "/privacy-requests": "privacy.requests", "/manual": "manual.view", "/partners": "partners.manage", "/messages": "messages.inbox",
    "/checkins": "checkins.manage", "/flags": "flags.manage", "/referrals": "referrals.manage",
  };
  for (const [person, user] of Object.entries(PEOPLE)) {
    const shown = items({ ...user, hubs: user.hubs ?? [] });
    for (const [href, action] of Object.entries(pages)) assert.equal(shown.some(item => item.href === href), can(user, action), `${person}: ${href}`);
  }
  const recruitment = items({ role: "staff", hubs: ["recruitment"] });
  assert.ok(recruitment.some(item => item.label === "Opportunities"), "Recruitment staff see Opportunities");
  const creatives = items({ role: "staff", hubs: ["creatives"] });
  assert.equal(creatives.find(item => item.label === "CV Review")?.nested, undefined, "CV Review stands alone without the admins' Players parent");
  assert.equal(items({ role: "admin", hubs: [] }).find(item => item.label === "CV Review")?.nested, true, "admins still see it nested under Players");
});
