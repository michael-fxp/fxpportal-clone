import { DEFAULT_STAFF_HUB_KEYS, hubLabel, roleLabels, STAFF_HUBS } from "@/lib/hubs";
import type { Role } from "@/lib/hubs";
import { STAFF_INVITE_SECONDS, STAFF_INVITE_SUBJECT } from "@/lib/staff-auth-mail";
import { EMAIL_PREVIEW_CAPTION, shot } from "./types";
import type { Manual, ManualImage, ManualStep } from "./types";

/**
 * User Manual, section 1: user management (plan 0099). Text is ASD-STE100 Simplified Technical English:
 * short sentences, active voice, one instruction per step. Role and workspace names come from `hubs.ts`, so labels do not drift.
 * Update this file when a plan changes how accounts are created, invited, edited or disabled.
 */
export type ManualRolePart = { role: Role; label: string; summary: string; create: string[]; resendInvite: string[]; edit: string[]; deactivate: string[]; access: string[] };
export type ManualSection = { id: string; title: string; intro: string[]; lastChecked: string; roles: ManualRolePart[]; staffWorkspaces: { label: string; opens: string; defaultOn: boolean }[]; guards: string[] };

export const MANUAL_SUBSECTIONS = [
  ["create", "Create or invite the account"],
  ["resendInvite", "Resend the invitation"],
  ["edit", "Edit the account"],
  ["deactivate", "Disable the account"],
  ["access", "What this role can open"],
] as const satisfies readonly (readonly [keyof ManualRolePart, string])[];

const offByDefault = STAFF_HUBS.filter(hub => !DEFAULT_STAFF_HUB_KEYS.includes(hub.key)).map(hub => hub.label).join(", ");

const managedCreate = (label: string) => [
  "Go to Users.",
  "Click Invite user.",
  `Type the name and the login email. Set the role to ${label}.`,
  "The Password field has a password that the portal made for this account only. The password is hidden. To see it, click the Show password button.",
  "To get a different password, click Regenerate.",
  "Click the button that creates the account.",
  "The window has the password one more time, hidden. Click Copy, then give the password to the user.",
  "Click Done. After this, the portal cannot show the password again.",
  "The account starts with the status Invited.",
  "The user must change this password at the first sign-in.",
  "After the change, the status of the account becomes Active.",
  "The portal does not accept a login email that another account uses.",
];

const managedResend = [
  "Use this procedure only when the account status is Invited.",
  "Go to Users. Click the name of the user to open the account page.",
  "Click Resend invitation.",
  "The portal sends a password reset email to the user. The new invitation is valid for 7 days.",
  "The portal cancels the older invitations of this user.",
  "If email delivery is not available, the portal shows an error and sends no email.",
  "To give a new password, open the row menu in Users. Click Reset password.",
  "The window has a new password for this account only. The password is hidden. To see it, click the Show password button. To get a different password, click Regenerate.",
  "Click Reset password. The window has the password one more time, hidden.",
  "Click Copy, then give the password to the user. Click Done.",
  "Reset password signs the user out. The user must change the password at the next sign-in. The status does not change.",
  "If the user loses the password, do Reset password again. The portal cannot show an old password.",
];

const managedEdit = [
  "Go to Users.",
  "Open the row menu of the user. Click Edit.",
  "Change the name, the login email, the role or the workspace access.",
  "Save the changes.",
  "You can also make these changes on the account page. The account page also has the Status field.",
  "The portal sends no email when you change the login email.",
  "When you change the role or the workspace access, the portal signs the user out.",
  "The portal does not accept a login email that another account uses.",
];

/** Issue #724: the GHL user of a Highlight Editor. */
const editorGhlUser = [
  `The account page of a staff member with the ${hubLabel("highlight_editors")} workspace has a GHL user field.`,
  "Select the GHL user of this person. Click Save GHL user.",
  "The portal selects the GHL user with the same email before you save. It does not store this selection until you click Save GHL user.",
  "When the portal assigns a video to this person, it makes the saved GHL user the Owner of the player contact in GHL.",
  "With no saved GHL user, the portal uses the GHL user with the same email.",
  "One GHL user can be linked to one editor only.",
  "When you save a GHL user, the portal tries the missed Owner updates of this editor again. It does not change an Owner that is already set.",
  "To remove the link, click Clear GHL user. The portal also removes the link when the account loses this workspace or the Staff role.",
  "The GHL user column in Users shows the linked GHL user of each editor.",
];

const deactivate = [
  "Go to Users.",
  "Open the row menu of the user. Click Disable.",
  "As an alternative, open the account page. Click Disable account.",
  "The status becomes Disabled. The portal signs the user out on all devices.",
  "To enable the account again, open the account page. Set the Status field to Active.",
  "For an account with the status Invited, you can click Revoke invitation on the account page. This cancels the invitation and disables the account.",
  "To sign the user out on all devices without a status change, click Revoke sessions on the account page.",
];

export const userManagement: ManualSection = {
  id: "user-management",
  title: "User management",
  lastChecked: "30 Dec 2026",
  intro: [
    `The portal has five roles: ${(["admin", "staff", "closer", "player", "parent"] as const).map(role => roleLabels[role]).join(", ")}.`,
    "Only an admin can open Users and manage accounts.",
    `Invite user gives the roles ${roleLabels.admin}, ${roleLabels.staff} and ${roleLabels.closer}. You cannot make a ${roleLabels.player} or ${roleLabels.parent} account with Invite user.`,
    "The Workspace access field shows the workspaces of each account.",
  ],
  guards: [
    "The portal does not let you remove the admin role from the last active admin.",
    "The portal does not let you disable the last active admin.",
    "The portal does not let you remove the Player Approver switch from the last active Player Approver. First, give the switch to a different active admin.",
    "You must be an active admin to manage accounts. You must also complete your own password change first.",
  ],
  staffWorkspaces: STAFF_HUBS.map(hub => ({
    label: hub.label,
    opens: hub.key === "highlight_editors" ? "The Editing page and the Highlight Editors workspace." : hub.key === "creatives" ? "The Assets item in the sidebar. This page is not available yet." : `The ${hub.label} workspace card on the Workspaces page.`,
    defaultOn: DEFAULT_STAFF_HUB_KEYS.includes(hub.key),
  })),
  roles: [
    {
      role: "admin", label: roleLabels.admin,
      summary: "An admin manages accounts, players, approvals and all workspaces.",
      create: managedCreate(roleLabels.admin),
      resendInvite: managedResend,
      edit: [...managedEdit, "An admin always has all workspaces. You cannot change this.", "On the account page of an active admin, you can set the Player Approver switch."],
      deactivate,
      access: ["An admin sees all items in the sidebar.", "An admin has all workspaces.", "Only an admin can open Users, Players, CV Review, Videos and this User Manual."],
    },
    {
      role: "staff", label: roleLabels.staff,
      summary: "A staff member works in the workspaces that an admin gives.",
      create: [...managedCreate(roleLabels.staff), `Select the workspaces in Workspace access. Select a minimum of one workspace.`, `If you select no workspaces, the account gets all staff workspaces except ${offByDefault}.`],
      resendInvite: managedResend,
      edit: [...managedEdit, "A staff member must have a minimum of one workspace.", ...editorGhlUser],
      deactivate,
      access: [
        `You can give these workspaces to staff: ${STAFF_HUBS.map(hub => hub.label).join(", ")}.`,
        `${offByDefault} is off by default. Select it for each person who edits highlight videos.`,
        `You cannot give ${hubLabel("closers")} to staff. The Closer Dashboard is only for the admin and Closer roles.`,
        "Staff see Dashboard, Workspaces, Settings and the items of their workspaces. Staff do not see admin items.",
      ],
    },
    {
      role: "closer", label: roleLabels.closer,
      summary: "A closer registers players and follows the approval of each registration.",
      create: managedCreate(roleLabels.closer),
      resendInvite: managedResend,
      edit: [...managedEdit, `A closer always has only the ${hubLabel("closers")} workspace. You cannot change this.`],
      deactivate,
      access: [
        "A closer sees the Closer Dashboard, Onboard Player, My Players, Approvals and Settings.",
        "In Approvals, a closer sees only the registrations of that closer. A closer cannot approve or reject.",
      ],
    },
    {
      role: "player", label: roleLabels.player,
      summary: "A player uses the portal for the own profile, CV and video.",
      create: [
        "You cannot make a player account with Invite user.",
        "The portal makes a player account in these cases:",
        "An admin approves the registration of the player.",
        "An admin imports the player from GHL, or imports the player by email.",
        "An admin clicks Create accounts and send invites in the Player accounts card.",
        "The account starts with the status Invited and has no password.",
        "The portal sends an activation link to the player by email.",
        "The activation link works one time only. It works until the place held date at 23:59 player time. It works at least 72 hours. With no held date it works 30 days.",
        "With the new payment flow, the closer setup makes the account.",
        "The Acceptance Letter email then carries an Open your portal button, which opens the set-password page. That link follows the same rule.",
        "The player opens the link, ticks the Privacy Policy box and sets a password. For a player under 18, a parent or guardian ticks the box. Then the status becomes Active.",
      ],
      resendInvite: [
        "Use this procedure only when the account status is Invited.",
        "Go to Users.",
        "Open the row menu of the player. Click Resend invite.",
        "In the window, click Resend invite.",
        "The portal sends a new activation link. The new link follows the same rule. It works until the place held date, at least 72 hours, or 30 days with no held date.",
        "The new link stops all older links of this player.",
        "You can also click Resend login link on the registration in Approvals.",
        "The player can also click Send me a new link on the sign-in page.",
        "You can also click Resend invitation on the account page.",
        "If email delivery is not available, the portal shows an error and sends no email.",
        "Reset password is not available for players.",
      ],
      edit: [
        "Go to Users.",
        "Open the row menu of the player. Click Edit.",
        "Change the name or the login email.",
        "Save the changes.",
        "The portal sends no email when you change the login email.",
        "A player has no workspaces.",
        "The role list in Edit shows only Admin, Staff and Closer.",
      ],
      deactivate,
      access: ["A player sees Home and Settings.", "A player has no workspaces.", "A player sees only the own profile, CV and video."],
    },
    {
      role: "parent", label: roleLabels.parent,
      summary: "A parent uses the player portal for their child, as the player does. The parent has an own login, never the login of the player. The activity log names what the parent does as the parent's name and (Guardian).",
      create: [
        "You cannot make a parent account with Invite user.",
        "The portal makes a parent account when a guardian filled in the registration with the new payment flow.",
        "The parent gets an own Acceptance Letter email with a Set your password button. That link follows the same rule as the player link.",
        "On the set-password page, a parent of a player under 18 ticks the Privacy Policy box for that player.",
        "The portal does not use a parent email that a staff, closer, admin or player account uses.",
        "The portal does not use a parent email that is the email of the player.",
        "In these cases, the registration in Approvals shows the reason. Nothing is linked.",
        "To send the parent setup later, open the registration in Approvals. In the Player section, click the row Invite parent. A form opens. Click Invite parent in the form.",
        "To invite a parent for any player, open the registration in Approvals. In the Player section, click the row Invite parent. Type the parent email and, if you know it, the name. Click Invite parent in the form.",
        "To remove a parent, open the registration in Approvals. Click Remove parent. The parent stops acting for the player at once. The parent account stays.",
        "A parent with more than one child chooses the child after sign-in and can switch child in the banner at the top. Group chats, the player's password and the account deletion stay with the player.",
        "The registration log records each invite and each removal with your name. It does not record the email.",
      ],
      resendInvite: [
        "Use this procedure only when the account status is Invited.",
        "Go to Users. Open the row menu of the parent. Click Resend invite.",
        "You can also click Resend parent login link on the registration in Approvals.",
        "The portal sends a new link. The new link follows the same rule and stops all older links.",
        "The parent can also click Send me a new link on the sign-in page.",
      ],
      edit: [
        "Go to Users.",
        "Open the row menu of the parent. Click Edit.",
        "Change the name or the login email.",
        "Save the changes.",
        "A parent has no workspaces.",
      ],
      deactivate,
      access: [
        "A parent sees only the Parent page.",
        "For each linked child, the Parent page shows the payment status, the next payment and an overdue payment.",
        "It also shows the Window ready score or the status stage, the Acceptance Letter and the invoices.",
        "A parent does not see club feedback, messages, opportunity requests or the CV form answers.",
        "A parent cannot pay, upload or change data.",
      ],
    },
    {
      role: "partner", label: roleLabels.partner,
      summary: "A partner is a placement partner, such as an agency or a scout. The partner has an own login for the partner portal.",
      create: [
        "You cannot make a partner account with Invite user.",
        "Go to Partners. Find the row of the partner. Click Invite login.",
        "Type the name and the email of the person. Click Send invite.",
        "The portal makes the account and links it to the partner. Then it sends a Set your password email. That link is valid for 7 days.",
        "If the email does not go, the portal does not keep the account. Correct the problem and try again.",
        "A partner can have one login. An archived partner cannot get a login.",
      ],
      resendInvite: [
        "Use this procedure only when the login status is Invited.",
        "Go to Partners. Click Resend invite on the row of the partner.",
        "You can also go to Users. Open the row menu of the partner. Click Resend invite.",
        "The portal sends a new link. The new link is valid for 7 days and stops all older links.",
      ],
      edit: [
        "Go to Users.",
        "Open the row menu of the partner. Click Edit.",
        "Change the name or the login email.",
        "Save the changes.",
        "You cannot change the role of a partner. A partner has no workspaces.",
        "To set the countries of a partner, go to Partners. Click Countries on the row of the partner.",
      ],
      deactivate: [
        ...deactivate,
        "When you archive a partner on the Partners page, the portal also disables the login of that partner and signs it out.",
        "When you restore the partner, the login stays disabled. To enable it, go to Users.",
      ],
      access: [
        "A partner sees only the Partner pages: My players and Opportunities.",
        "A partner cannot open staff, player or parent pages.",
        "A partner never sees the email, the phone or the GHL contact of a player.",
        "On the Partner page, the partner sees every player you assigned to that partner on Partners: the name, position, age, passport and level.",
        "The partner can open the CV without contact details, but only after an admin confirmed the partner copy in CV Review. Until then the page says CV not available.",
        "The partner can watch the finished highlight video when it is uploaded to the portal. Until then the page says Video not ready.",
        "When you remove a player from a partner, the partner cannot open that player any more.",
        "A partner can send an opportunity at a club: Partner page, Send an opportunity. When you set countries for the partner, the partner can choose only those countries. When you set none, the partner can choose any country.",
        "A new opportunity from a partner shows on the From partners tab of Opportunities. Admins and Recruitment staff get a notification.",
        "Click Publish to open the opportunity form with the values of the partner. Check them and click Publish. The portal adds an open opportunity and alerts the live players it fits. The team and the offer stay with the submission. Players never see them.",
        "Click Decline to refuse it. Enter the reason. The partner sees the reason and the status of each opportunity that the partner sent.",
      ],
    },
  ],
};

const ID = "user-management";
const image = (name: string, alt: string, caption?: string) => shot(ID, name, alt, caption);
const inviteDays = STAFF_INVITE_SECONDS / 86400;

/** The screenshot (and for staff invitations, the email facts) of each role step (plan 0101). Steps with no entry have text only. */
const extras: Partial<Record<`${Role}:${(typeof MANUAL_SUBSECTIONS)[number][0]}`, { image?: ManualImage; facts?: ManualStep["facts"] }>> = {
  "admin:create": { image: image("invite-user", "The Invite user window with the name, login email, role and the password field. The password is blurred.", "The Invite user window. The password is blurred.") },
  "admin:resendInvite": { image: image("account-page", "The account page of a user with the status Invited and the Resend invitation button.") },
  "admin:edit": { image: image("edit-user", "The Edit user window with the display name, login email, role and workspace access.") },
  "admin:deactivate": { image: image("disable-user", "The Disable account window that asks you to confirm.") },
  "staff:create": { image: image("invite-staff", "The Invite user window with the role Staff and the Workspace access list.") },
  "staff:resendInvite": {
    image: image("email-staff-invite", "The invitation email to a staff member with the Activate account button.", EMAIL_PREVIEW_CAPTION),
    facts: [{ label: "Subject", value: STAFF_INVITE_SUBJECT }, { label: "To", value: "The user" }, { label: "Button", value: "Activate account" }, { label: "Link valid for", value: `${inviteDays} days` }],
  },
  "player:create": { image: image("approvals-list", "The Approvals page with a list of player registrations.") },
  "player:resendInvite": { image: image("resend-invite", "The Resend invite window for a player with the status Invited.") },
};

const workspaceLines = userManagement.staffWorkspaces.map(row => `${row.label}: ${row.opens} New staff: ${row.defaultOn ? "On" : "Off"}.`);

/** Section 1 as a manual of the User Manual table (plan 0101): the overview, the rules, then the five tasks of each role. */
export const userManagementManual: Manual = {
  id: ID,
  title: userManagement.title,
  summary: "Create, invite, edit and disable the accounts of admins, staff, closers, players, parents and partners.",
  lastChecked: userManagement.lastChecked,
  sections: [
    { title: "Roles and the Users page", lines: userManagement.intro, image: image("users-list", "The Users page with the list of accounts, the search field and the Invite user button.") },
    { title: "Rules for all accounts", lines: userManagement.guards },
    ...userManagement.roles.flatMap(part => MANUAL_SUBSECTIONS.map(([key, title]): ManualStep => {
      const extra = extras[`${part.role}:${key}`];
      const lines = part.role === "staff" && key === "access" ? [...part[key], ...workspaceLines] : part[key];
      return { title: `${part.label}: ${title}`, lines, ...(extra?.facts ? { facts: extra.facts } : {}), ...(extra?.image ? { image: extra.image } : {}) };
    })),
  ],
};
