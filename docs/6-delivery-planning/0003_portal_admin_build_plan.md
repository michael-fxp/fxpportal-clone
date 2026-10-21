# Portal Admin build plan

Status: planning only. Confirmed: admin-invited email/password login and one combined player/guardian role per user. Players under 16 must have a guardian. Under-16 players and guardians use one shared login; guardian contact details are stored on the player record.

## Deliverable

Build `apps/portal-admin`: a full-stack Next.js admin application on Cloudflare Workers with D1 persistence. Build `apps/shared/design-system`: a reusable React component package with an independent component gallery started by `pnpm run preview`.

Initial screens: login and manage users. Manage accounts for admin, player/guardian, coach, partner and closer. Only admins access user management; other roles receive an access-denied page until their own applications exist.

## Repository layout

```text
package.json                         # pinned pnpm, workspace commands
pnpm-workspace.yaml
pnpm-lock.yaml
apps/
  portal-admin/
    src/app/
      (auth)/login/page.tsx
      (auth)/accept-invite/page.tsx
      (auth)/reset-password/page.tsx  # expiring password reset links
      (admin)/layout.tsx
      (admin)/users/page.tsx
      (admin)/users/[id]/page.tsx
      forbidden/page.tsx
      api/auth/...
      api/users/...
    src/components/                  # admin-specific composed views
    src/server/{auth,db,users,audit}/
    src/lib/env.ts                   # typed, server-only environment access
    migrations/
    scripts/                         # admin bootstrap, secrets upload
    next.config.ts
    open-next.config.ts
    wrangler.jsonc
    .env.example
  shared/design-system/
    src/{components,tokens,styles,assets}/
    preview/                         # interactive React + Vite gallery
    package.json                     # @fxp/design-system
    vite.config.ts
    README.md
```

Use explicit workspace entries for `apps/portal-admin` and `apps/shared/design-system`. Existing admin/affiliate projects retain their current package managers and lockfiles initially; do not accidentally include the duplicate nested affiliate project. Add `workspace:*` dependency from portal-admin to the design system. Use TypeScript and shared package exports; mark interactive component entrypoints as client components for Next.js.

## 1. Workspace and runtime foundation

- Add root pnpm scripts: `dev:admin`, `preview:admin`, `preview`, `build`, `lint`, `typecheck`, `test`.
- Root `pnpm run preview` forwards to the design-system gallery. Running that command inside `apps/shared/design-system` also works without a preceding build.
- Scaffold actual Next.js App Router with TypeScript. Manually configure `@opennextjs/cloudflare`, Wrangler, static asset binding, `nodejs_compat`, generated binding types, and a compatible pinned version set.
- Cloudflare currently recommends vinext for new Next.js-style projects. This plan deliberately uses actual Next.js plus OpenNext to satisfy the requested framework; do not let automatic setup silently substitute vinext.
- First validate an SSR route, server mutation, D1 query and workspace component in local Workers preview. This runtime spike must pass before building auth.
- D1 binding `DB`, separate local/staging/production databases, versioned SQL migrations, indexed queries and parameter binding. No KV dependency required for this initial scope.

Completion: local Next.js dev and production-build Workers preview both render and read/write isolated local D1.

## 2. Extract the onboarding design system

Source: `apps/admin/onboarding.html` and its dropdown, selection-dropdown, checkbox and upload modules. Use the final active light theme, not the superseded light/purple or dark theme declarations earlier in the file.

- Tokens: canvas `#f5f6f8`, surface `#ffffff`, text `#17191c`, muted `#667085`, border `#d8dfeb`, action `#cda249`, accent `#916b1a`, error `#b42336`; preserve Inter typography, spacing, pill buttons, 16px fields and 24px cards. Verify remaining values against computed styles.
- Consolidate CSS into semantic tokens and component styles. Extract logo assets from embedded data URLs where appropriate.
- Port reusable behavior into typed React components, rather than retaining global DOM listeners or copying the entire onboarding page.
- Components: Button/IconButton, FormField/Input/PasswordInput/Textarea, Checkbox, RadioGroup/ChoiceCard, Select/SearchableSelect/MultiSelect, PhoneInput, UploadDropzone, Card, Tabs, Alert, Badge, Progress/Stepper and form layout helpers.
- Add components needed by manage-users using the same tokens: dialog/drawer, confirmation dialog, data table, pagination, empty/loading/error states and toast feedback. Clearly distinguish these new components from extracted ones.
- Separate domain data such as player positions, GHL mappings and payment providers from generic UI components. Upload components expose callbacks; they do not include storage or GHL clients.
- Gallery sections: tokens/typography, component variants, hover/focus/disabled/error/loading states, keyboard interaction, responsive examples and composed login/user-form examples. Use fictional data only.
- Accessible labels, keyboard navigation, focus management, contrast checks and reduced-motion support. The actual gallery must import the same package exports as the app.

Completion: both screens use shared components; the gallery previews every exported component and state without credentials or database access.

## 3. Data and access model

Confirmed: one role per user, selected from `admin`, `player_guardian`, `coach`, `partner`, `closer`. Each player/guardian account has one shared login and the `player_guardian` permission role. For under-16 players, guardian details belong to the player profile; no separate guardian user or credentials are created.

- `users`: ID, normalized unique email, display name, invited/active/disabled status, timestamps.
- `users.role`: one constrained role value per user; no multiple-role assignment UI.
- Player profile: date of birth, with an automatically derived guardian-required flag for players under 16. Calculate calendar age on the server using a configured business date/timezone, not a fixed day count; re-evaluate on DOB changes and relevant writes.
- Require verified DOB and guardian contact details before activating an under-16 player account. Draft/invited records may remain incomplete. The UI automatically reveals required guardian fields; the API enforces the same rule. Do not invent a guardian or silently create an account.
- Store guardian name, email, phone and relationship to the player in a guardian contact record linked to the player profile. Require these fields for under-16 players. Keep the shared account login email distinct from player/guardian contact emails; the admin selects the login email when inviting the account.
- Player and guardian use the same account credentials and access the same player record. Invitation, password reset and notifications about account security use that account’s verified login email. Audit events identify the shared account and cannot distinguish whether the player or guardian performed an action.
- Turning 16 removes the age-based guardian requirement but does not delete saved guardian information, change credentials or alter account access automatically.
- Auth-library tables for credentials, sessions, invitations and verification/reset tokens, as required by the selected login method. Store password hashes and hashed one-time tokens, never plaintext passwords.
- `audit_events`: actor, action, affected user, timestamp and allowlisted change metadata; exclude passwords, tokens and secrets.
- D1 is authoritative for new app identity/roles. Existing GHL contacts are not automatically converted into login accounts. Import/SSO with existing systems is a separately scoped follow-up.
- Enforce permissions in every server action/route and data query. Hiding navigation alone is insufficient. Anonymous users cannot access user data; non-admin users cannot manage users.
- Protect the final active admin from demotion/disable. Disabled users lose access immediately; role changes invalidate stale privileges.

## 4. Login

Confirmed: invite-only email/password accounts. Admins invite users; no public registration.

- Select a maintained authentication library after proving its D1 adapter, password hashing and session handling work within Workers runtime/CPU constraints. Do not implement custom authentication cryptography.
- Login states: idle, submitting, invalid credentials, disabled/invited account and service failure. Avoid account enumeration in public responses.
- Secure HttpOnly cookies, appropriate SameSite setting, expiration, logout/session revocation, origin/CSRF checks and throttling.
- Invitation acceptance establishes verified account ownership. Include expiring, single-use password reset links and revoke sessions after a password reset.
- Choose an email delivery integration and expose it through a server-only adapter. Local development uses a local mail sink; real email delivery requires provider configuration.
- Bootstrap the first admin through an explicit CLI command using a private input; no committed default credentials or automatic production seed account.

## 5. Manage users

- User list: server-side search, role/status filters, pagination, name/email, role badges, status and created date.
- Create/invite account, edit profile, change the assigned role, resend/revoke invitation, disable/reactivate account and revoke sessions.
- User details: profile, guardian contact details where applicable, account status and recent audit events.
- Confirmation for sensitive changes; validate email uniqueness and allowed role values on the server.
- Disable accounts instead of hard deletion for this phase. Role dashboards and business access rules for coach/partner/closer are future work, beyond their account administration here.

Completion: admin can manage all requested account types; unauthorized API calls are denied and privilege changes take effect immediately.

## 6. dotenvx and deployment

- Use per-app `.env.local`, `.env.staging`, `.env.production` managed by dotenvx. Private `.env.keys` and all real environment files stay ignored under repository policy, including encrypted files. Commit placeholder-only `.env.example`.
- Wrap local dev, Workers preview and deployment scripts in dotenvx. Explicitly configure Wrangler's required runtime secret names and verify decrypted process values reach the local binding context. Avoid competing `.dev.vars` files in the new app.
- For production, a deployment helper reads an allowlist of decrypted runtime secrets and sends JSON through stdin to `wrangler secret bulk`. No shell interpolation, logs, committed plaintext or generated secret files.
- Loading dotenvx during build does not itself install runtime secrets on Cloudflare. Upload secrets explicitly, then deploy and verify a non-sensitive readiness endpoint.
- Only intentional public configuration uses `NEXT_PUBLIC_*`. Keep auth/email secrets server-only. Account IDs and D1 bindings belong in environment-specific Wrangler configuration.
- Local/staging data and credentials remain isolated from production. CI runs checks/build before a staging release; production release applies reviewed migrations before the compatible application version.
- Document fresh-machine setup, migrations, first-admin bootstrap, key recovery, secret rotation, staging/production deployment and application rollback. Application rollback does not reverse D1 schema changes; prefer additive compatible migrations.

## 7. Verification and handover

- Runtime integration: SSR, D1 migrations, auth session and user mutation work in Workers preview, not only the Node development server.
- Access tests: anonymous/non-admin denied; role tampering denied; cross-account access denied; disabled sessions revoked; last-admin safeguard works.
- Workflow tests: invitation acceptance/reuse/expiry, login/logout, reset where applicable, email uniqueness, filters/pagination, role updates and required guardian contact validation. Cover the day before the 16th birthday, the birthday itself, missing/invalid DOB, leap-day birthdays under the agreed age policy, and attempts to bypass guardian requirements through the API.
- Component checks: keyboard/focus/error states plus responsive visual comparison with onboarding at phone and desktop widths.
- Build/lint/typecheck and end-to-end login → manage user → disable → denied-login flow.
- Clean checkout check: install, prepare local env, apply local migrations, bootstrap admin, start app and run gallery using documented commands.

## Implementation order

1. Prove Next.js/OpenNext/D1 runtime compatibility using the confirmed login and shared player/guardian account model.
2. Add pnpm workspace and extract design tokens/components/gallery.
3. Add D1 schema, environment validation, dotenvx workflow and auth.
4. Build manage-users screens, server permissions and audit events.
5. Run integration/accessibility checks; document setup and deploy staging.

This plan creates a new foundation; it does not authorize deleting or replacing the existing deployed portals.

## References

- [Cloudflare OpenNext guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)
- [D1 Worker binding API](https://developers.cloudflare.com/d1/worker-api/)
- [dotenvx Cloudflare guide](https://dotenvx.com/docs/cloudflare/)
