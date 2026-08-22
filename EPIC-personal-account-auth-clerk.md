# CMD Social Epic: Personal Account And Clerk Auth

## Status

This epic is closed. Clerk is the sole runtime auth provider on `main`.

- PR #48 completed the sign-in, session, user-mapping, route, and legacy-auth cutover.
- PR #93 hardened Clerk lifecycle webhook activity and replay handling.
- PR #113 added Clerk-synced first and last names while keeping `display_name` under CMD Social control.

## Product Principle

Authentication should feel invisible, trustworthy, and boring.

CMD Social should prefer:

- provider-managed auth over custom security surface area
- email as fixed account identity
- Google and magic-link style sign-in without passwords
- workspace membership and product permissions in CMD Social's database
- restrained account settings that expose user-meaningful controls, not auth plumbing

## Shipped State

The app now uses:

- Clerk components on `/login` and `/signup`
- Clerk middleware and Clerk-backed sessions
- a unique `users.clerk_user_id` mapping for each Clerk Identity
- verified-email linking and first-sign-in provisioning for the CMD Social User Record
- Clerk webhooks for user updates and deletions
- CMD Social-owned workspace membership, roles, invitations, and active workspace state
- migration `0048_remove_legacy_auth`, which removed app-owned sessions, magic links, Google auth storage, and password storage

## Ownership Boundary

Clerk owns:

- hosted/sign-in account entry
- Google sign-in
- magic-link or email-code sign-in
- session lifecycle
- auth security hardening
- future MFA or account recovery needs

CMD Social owns:

- local `users` product record
- workspace membership and active workspace
- workspace roles and invitations
- connected social accounts
- publishing ownership and audit context
- account-level product preferences

## Product Decisions

- Email is immutable in the product after account creation.
- Magic-link signup and login are one flow: existing email signs in, new email creates the account.
- Google sign-in resolves by verified email and should land in the same CMD Social account.
- Do not expose Google connection management inside Settings just because the backend supports linking.
- Account Settings should stay focused on display name, fixed email, sessions, and later meaningful preferences.
- Do not build custom MFA, recovery, device management, or advanced session UX. Use Clerk when the product needs them.

## Completed Migration

### 1. Freeze Custom Auth Scope

- Custom auth expansion stopped before the cutover.
- No current runtime path depends on `password_hash`, app-owned magic links, or custom Google OAuth routes.

### 2. Clerk Integration Spike

- Clerk configuration and middleware are active.
- Login and Signup use Clerk components inside CMD Social routes.
- Clerk owns the configured Google and email sign-in methods.

### 3. User Mapping

- `users.clerk_user_id` stores the stable Clerk user identifier.
- The first signed-in request finds or creates the CMD Social User Record by verified email.
- New users still receive the existing workspace provisioning flow.
- Active workspace and memberships remain in CMD Social.

### 4. Route And Session Cutover

- `getCurrentSession` and `requireCurrentUser` resolve Clerk identity while keeping product call sites stable.
- App-owned `user_sessions` no longer exist.
- Sign-out and auth redirects use Clerk behavior.

### 5. Cleanup

- Migration `0048_remove_legacy_auth` removed the custom auth tables and `users.password_hash`.
- Legacy auth routes, actions, helpers, and tests no longer serve runtime auth.
- Account Settings describes the Clerk-backed product identity boundary.

## Non-Goals

Do not spend this epic on:

- polishing custom auth UI that Clerk will replace
- adding password support
- self-serve email changes
- provider-linking controls in Settings
- custom MFA or account recovery outside Clerk
- app-owned per-device session metadata without a clear product need
- billing or organization plans

## Resolved Decisions

- Map the Clerk user ID through the unique `users.clerk_user_id` column instead of replacing CMD Social's numeric user ID.
- Provision or link the CMD Social User Record on the first signed-in request, before product flows such as invite acceptance need it.
- Use Clerk components inside CMD Social's `/login` and `/signup` pages.
- Remove legacy auth storage after cutover; link any existing matching user by verified email.

## Decision Rule

Before adding any auth work, ask:

Does this belong to Clerk auth or to CMD Social's product identity and workspace model?

Keep sign-in, session security, recovery, and provider identity in Clerk. Keep product data and permissions in CMD Social.
