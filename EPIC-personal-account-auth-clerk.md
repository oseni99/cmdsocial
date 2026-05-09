# CMD Social Epic: Personal Account And Clerk Auth

## Status

This epic is planned.

Stop expanding the current custom auth system beyond fixes needed to keep local development and active product flows working. The next serious auth investment should be a controlled migration to Clerk.

## Product Principle

Authentication should feel invisible, trustworthy, and boring.

CMD Social should prefer:

- provider-managed auth over custom security surface area
- email as fixed account identity
- Google and magic-link style sign-in without passwords
- workspace membership and product permissions in CMD Social's database
- restrained account settings that expose user-meaningful controls, not auth plumbing

## Current Bridge State

The app currently has temporary in-house auth scaffolding:

- magic-link account creation and sign-in
- Google OAuth sign-in
- HTTP-only app sessions in `user_sessions`
- local `users` records tied to workspace membership
- password UI removed and password server actions removed from active runtime flows

Treat this as a bridge, not the long-term auth platform.

## Target Direction

Use Clerk as the production auth layer while keeping CMD Social's product model in the app database.

Clerk should own:

- hosted/sign-in account entry
- Google sign-in
- magic-link or email-code sign-in
- session lifecycle
- auth security hardening
- future MFA or account recovery needs

CMD Social should continue to own:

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
- Do not build custom MFA, recovery, device management, or advanced session UX before the Clerk migration.

## Migration Plan

### 1. Freeze Custom Auth Scope

- Stop adding custom auth features beyond bridge fixes.
- Keep current auth working until Clerk can replace it safely.
- Avoid new dependencies on `password_hash`, custom magic-link tables, or custom Google OAuth routes.

### 2. Clerk Integration Spike

- Add Clerk configuration and middleware.
- Replace Login and Signup entry with Clerk-managed sign-in.
- Confirm Google plus magic-link/email-code support matches the desired product model.
- Confirm local dev setup is easy enough for daily product work.

### 3. User Mapping

- Add a stable Clerk user identifier to local `users`.
- On first Clerk-authenticated request, find or create the local product user by verified email.
- Preserve the existing workspace provisioning behavior for new users.
- Keep active workspace and memberships local.

### 4. Route And Session Cutover

- Replace `getCurrentSession` and `requireCurrentUser` internals with Clerk-backed identity lookup.
- Keep call sites stable where possible so product routes do not churn.
- Remove dependency on app-owned `user_sessions` after the cutover is verified.
- Keep `/logout` and auth redirects aligned with Clerk behavior.

### 5. Cleanup

- Remove custom magic-link routes/actions/tables after Clerk sign-in is live.
- Remove custom Google OAuth auth routes after Clerk Google sign-in is live.
- Remove legacy password helper/tests and `users.password_hash` with an explicit migration.
- Trim Account Settings copy so it describes product identity, not implementation details.

## Non-Goals

Do not spend this epic on:

- polishing custom auth UI that Clerk will replace
- adding password support
- self-serve email changes
- provider-linking controls in Settings
- custom MFA or account recovery
- per-device session metadata before Clerk is in place
- billing or organization plans

## Open Questions

- Should Clerk's primary user id become the app's durable auth identifier, or should it be mapped through a separate nullable column first?
- Should the product allow invitation acceptance before local user provisioning, or should provisioning happen immediately after Clerk sign-in?
- Which Clerk sign-in surface best matches the desired minimal product feel: hosted Clerk pages or custom-styled Clerk components?
- Do we need to migrate existing local demo users, or can dev seed reset once Clerk is installed?

## Decision Rule

Before adding any auth work, ask:

Will this still matter after Clerk owns sign-in and sessions?

If not, do not build it in custom auth.
