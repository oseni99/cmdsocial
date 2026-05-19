# CMD Social

CMD Social is a workspace-based social publishing product for preparing content, adapting it per platform, and scheduling delivery through connected social accounts.

## Language

**Scheduling Intent**:
A user's request to create one or more scheduled publications from a content item's platform versions at a specific workspace time.
_Avoid_: publication row, worker claim, platform publish request

**Platform Version**:
The platform-specific version of a content item, with its own body, readiness state, review state, media mode, and preferred accounts.
_Avoid_: variant, channel version

**Connected Account**:
A workspace-owned social destination that CMD Social can publish to through a provider authorization.
_Avoid_: account, platform account

**Scheduling Failure**:
A product reason that prevents a scheduling intent from producing scheduled publications.
_Avoid_: redirect, thrown error, form error

**Schedule All**:
A scheduling intent that prepares every selected platform it can and schedules the resulting ready platform versions at one workspace time.
_Avoid_: bulk publish, auto publish

**Media Snapshot**:
The frozen media selection attached to a scheduled publication at scheduling time.
_Avoid_: live media lookup, current media selection

**Publishing History Group**:
A user-facing history row that represents one scheduled post across one or more platform-specific scheduled publications.
_Avoid_: raw publication row, delivery row, history cluster

**Clerk Identity**:
The external auth-provider user record owned by Clerk, including the Clerk user ID, first name, last name, verified emails, and provider-side account lifecycle events.
_Avoid_: app user, local user

**CMD Social User Record**:
The row in CMD Social's Postgres `users` table that maps a human identity into the product, including `clerk_user_id`, `email`, Clerk-synced `first_name` and `last_name`, CMD Social-owned `display_name`, account deactivation state, and workspace membership relationships.
_Avoid_: local DB, local user, local row

**Workspace Invitation**:
A pending invitation to join one workspace by email. Its invite link stays stable until the invitation expires, is revoked, or is accepted; Copy link and Resend reuse the same pending link instead of rotating it.
_Avoid_: regenerated invite link, fresh resend token

## Relationships

- A **Scheduling Intent** is created from one **Content Item**.
- A **Content Item** can have one **Platform Version** per supported platform.
- A **Scheduling Intent** targets one or more **Platform Versions** and **Connected Accounts**.
- A **Scheduling Intent** produces one or more scheduled publications when accepted.
- A **Scheduling Intent** can produce one **Scheduling Failure** instead of scheduled publications.
- A **Publishing History Group** can contain one or more scheduled publications from the same user-facing scheduled post.
- A **Publishing History Group** should have durable identity from the accepted scheduling flow instead of being inferred only from content and scheduled time.
- Publishing History is group-first: tabs, pagination, sorting, and search should operate on **Publishing History Groups** unless copy explicitly names platform-level deliveries.
- A **Publishing History Group** has one primary aggregate status; if any scheduled publication in the group needs user action, that status takes priority over fully successful deliveries.
- **Schedule All** may create missing **Platform Versions** from base content before applying readiness and review rules.
- **Schedule All** schedules only **Platform Versions** that satisfy validation, connected account, duplicate, and review rules.
- An auto-created **Platform Version** is saved as ready when it passes validation and invalid when it fails validation.
- **Schedule All** may infer a **Connected Account** for a platform only when that platform has exactly one active **Connected Account**.
- **Schedule All** allows partial success: at least one scheduled publication means the scheduling intent succeeds with skipped-target details.
- **Schedule All** fails only when no selected platform can produce a scheduled publication.
- Exact duplicate schedule targets are skipped; a scheduling intent fails only if every target is a duplicate or otherwise skipped.
- Platform-specific scheduling policy can prevent a target from being scheduled even when the platform version is otherwise ready.
- A scheduled publication uses a **Media Snapshot** created when the scheduling intent is accepted.
- Accepted scheduling targets are written atomically with their scheduled publications, **Media Snapshots**, and publication events.
- Minimum scheduling lead time is enforced as a **Scheduling Failure** before scheduled publications are created.
- A **Clerk Identity** can map to one **CMD Social User Record**.
- Clerk is the source of truth for auth-provider identity fields like first name and last name, while CMD Social owns `display_name` as a product-facing name Clerk does not read or write.
- A **Workspace Invitation** belongs to one workspace and one invited email address.
- A pending **Workspace Invitation** has one stable invite link until expiry; Resend sends that same link and Copy link copies that same link.

## Product Copy

- User-facing copy must describe the user's state and next action, not internal implementation details.
- Avoid exposing internal terms such as provider, delivery mode, worker, queue, background job, token rotation, webhook, database, or configuration in normal product surfaces.
- Internal details belong in logs, operations pages, or developer diagnostics. Product surfaces should translate those details into user-meaningful actions like reconnecting an account, retrying a post, copying an invite link, or sharing a link.

## Example dialogue

> **Dev:** "Does this **Scheduling Intent** already mean the worker is ready to publish?"
> **Domain expert:** "No. A **Scheduling Intent** is the user's request; scheduled publications are created only after the request passes validation."
>
> **Dev:** "Can one **Scheduling Intent** include multiple **Platform Versions**?"
> **Domain expert:** "Yes. Schedule all can create scheduled publications from several **Platform Versions** at the same workspace time."
>
> **Dev:** "Is a **Connected Account** the same as the user's login?"
> **Domain expert:** "No. A **Connected Account** is the social destination inside a workspace; the user's login identifies the human using CMD Social."
>
> **Dev:** "Is an invalid publish time a redirect or a **Scheduling Failure**?"
> **Domain expert:** "It is a **Scheduling Failure**; the server action later turns it into a redirect message."
>
> **Dev:** "If **Schedule All** creates a missing **Platform Version**, does that mean it must be scheduled?"
> **Domain expert:** "No. It can be prepared and still skipped if it is invalid, missing connected accounts, duplicated, or waiting for review approval."
>
> **Dev:** "What happens when base content cannot satisfy a platform's rules?"
> **Domain expert:** "**Schedule All** saves that **Platform Version** as invalid so the user can fix it later."
>
> **Dev:** "Can **Schedule All** pick between multiple Facebook pages?"
> **Domain expert:** "No. It only infers a **Connected Account** when there is exactly one active destination for that platform."
>
> **Dev:** "Should TikTok being invalid block LinkedIn from scheduling?"
> **Domain expert:** "No. **Schedule All** should schedule any ready platform versions and report skipped targets separately."
>
> **Dev:** "What if one selected target is already scheduled for that exact time?"
> **Domain expert:** "Skip that duplicate target and continue scheduling any new targets."
>
> **Dev:** "Is X duplicate protection just a UI warning?"
> **Domain expert:** "No. It is platform-specific scheduling policy and must be enforced before scheduled publications are created."
>
> **Dev:** "If the user edits media after scheduling, does the scheduled publication change?"
> **Domain expert:** "No. Scheduling creates a **Media Snapshot** so later edits do not accidentally change scheduled delivery."
>
> **Dev:** "Can a scheduled publication be created without its **Media Snapshot**?"
> **Domain expert:** "No. Accepted scheduling targets are written atomically with their snapshots and publication events."
>
> **Dev:** "Is scheduling too close to the current time just a form validation issue?"
> **Domain expert:** "No. Minimum lead time protects delivery reliability and is enforced as a **Scheduling Failure**."
>
> **Dev:** "When Clerk sends a `user.updated` webhook, should it update the display name?"
> **Domain expert:** "No. Clerk syncs first and last name into the **CMD Social User Record**. `display_name` is owned by CMD Social and is not overwritten by Clerk."
>
> **Dev:** "If one post goes to X and LinkedIn, should Publishing History show one row or two?"
> **Domain expert:** "One **Publishing History Group**. The row can show platform-level delivery detail, but the history surface counts and pages the user-facing post group."
>
> **Dev:** "If X published but LinkedIn failed, is that group Published or Failed?"
> **Domain expert:** "It should appear once with a needs-action status, because the user still has a delivery to fix; the row should explain the mixed outcome."
>
> **Dev:** "Can we infer a **Publishing History Group** from content item and scheduled time?"
> **Domain expert:** "Only as a temporary compatibility path. The accepted scheduling flow should assign durable group identity so two close scheduling intents do not collapse into one history row."

## Flagged ambiguities

- "Scheduling Intent" means the user's scheduling request before scheduled publications exist, not the publication rows created from that request.
- "Variant" is implementation language for **Platform Version** and should not be used in domain-facing architecture notes.
- "Account" is ambiguous; use **Connected Account** for publishable social destinations and **Workspace** for the customer account.
- "Redirect" is transport behavior; use **Scheduling Failure** for product reasons a scheduling intent cannot be accepted.
- Earlier discussion treated missing **Platform Versions** as skipped during **Schedule All**. Resolved: **Schedule All** may create missing **Platform Versions**, but scheduling still requires readiness and review approval.
- "Local DB" is ambiguous when discussing Clerk. Use **CMD Social Postgres database** for the database, and **CMD Social User Record** for the specific `users` row that maps a **Clerk Identity** into the product.
- "Publishing History count" is ambiguous unless it names the unit. Resolved: user-facing Publishing History counts **Publishing History Groups**; platform-level delivery counts are secondary detail.
- "Same content item near the same scheduled time" is not a reliable definition of one **Publishing History Group**. Resolved: durable group identity should come from the accepted scheduling flow.
