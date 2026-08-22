# CMD Social Epic: Scheduled Publication Delivery Architecture

## Status

This epic is open and unshipped on `main`.

GitHub issues #55–59 are closed, but their delivery modules did not reach `main`. PRs #65–69 merged through a stack of feature branches. PR #70 then merged only the Calendar read model into `main`. The current worker still keeps attempt handling, claim rules, preparation policy, and delivery lifecycle logic in `src/lib/publishing/queue-processor.ts`.

Before implementation resumes, reopen or replace issues #55–59 against current `main`. Do not treat their closed state as proof that this epic shipped.

CMD Social already has a Scheduling Intent module for creating scheduled publications. This epic covers the later worker-side lifecycle: claiming scheduled publications, safely preparing or publishing provider posts, recording attempts, retrying or stopping delivery, and reporting worker health.

## Product Principle

Scheduled Publication Delivery should be boring, safe, and observable.

CMD Social should prefer:

- duplicate-post prevention over automatic replay
- explicit delivery outcomes over hidden worker state
- provider preparation without early final publishing
- retry locality over scattered timing rules
- worker health language that matches what the worker can actually claim

## Current Main State

The worker still concentrates several concepts in one large queue processor:

- claim eligibility
- retry cooldowns
- stale publishing reclaim
- early provider media preparation
- publish attempt idempotency
- provider adapter calls
- publication state transitions
- worker health summaries

The code works, but the important delivery rules are hard to test through a small Interface. Deepening the modules should improve locality around duplicate prevention, retry behavior, and delivery observability without changing the external worker entry point.

## V1 Scope

Refactor the worker internals while keeping `processDuePublications` stable as the external seam.

### Core Requirements

- Keep the current `processDuePublications` return shape during the refactor.
- Keep the worker script, manual queue action, worker logs, and current callers working without call-site rewrites.
- Introduce deeper internal modules around Scheduled Publication Delivery.
- Preserve existing worker behavior and DB-backed tests while adding more focused module tests.
- Keep existing `publishAttempts.platformResponse` JSON marker storage for the first pass.
- Avoid schema migrations unless a later slice proves explicit columns are needed.
- Preserve the safety rule that a stale attempt with a provider-call-started marker and no receipt must not be automatically replayed.
- Preserve the rule that provider media may be prepared early, but final publishing must not happen before the scheduled time.

## Product Decisions

- **Scheduled Publication Delivery** is the domain term for the worker-side lifecycle after a Scheduling Intent has created scheduled publications.
- `processDuePublications` stays as the external seam for now.
- The first slice should extract a Publish Attempt Ledger.
- The Publish Attempt Ledger owns attempt/idempotency behavior only, not publication status transitions.
- The Publish Attempt Ledger should expose higher-level operations, not low-level JSON marker helpers.
- Stale attempt recovery should return typed outcomes: receipt found, provider call started without receipt, or no recovery signal.
- Claim Eligibility should own both deciding eligibility and performing the claim update.
- Claim Eligibility should append claim/reclaim publication events.
- Claim Eligibility should return claimed records with claim reasons.
- Concurrency stays outside Claim Eligibility for now.
- Early media preparation eligibility should move behind a worker-side preparation policy module using lightweight claim data.
- Scheduled Publication Delivery should own post-claim state transition decisions.
- Scheduled Publication Delivery should call provider adapters directly.
- Scheduled Publication Delivery should own publication status updates and publication events.
- Retry delay calculation belongs inside Scheduled Publication Delivery.
- Retry policy should stay as private functions inside Scheduled Publication Delivery until provider-specific policies emerge.
- Worker health alignment should be a later slice after Claim Eligibility exists.
- `CONTEXT.md` should keep only **Scheduled Publication Delivery** as the domain term; internal module names do not need glossary entries yet.

## Non-Goals

Do not spend this epic on:

- changing scheduling UI
- changing Calendar planning behavior
- changing provider adapter feature scope
- adding new retry storage columns in the first slice
- changing `processDuePublications` callers
- replacing the worker script runner
- adding a new queue technology

## Unshipped Implementation Plan

Every issue in this epic must keep the existing queue processor tests passing. Each slice should add focused tests for the newly deepened module rather than relying only on end-to-end worker runs.

### Issue 1: Publish Attempt Ledger

GitHub: https://github.com/oseni99/cmdsocial/issues/55

Tracker state: Closed, but not present on `main`.

Extract attempt/idempotency behavior behind a deeper module.

The module owns:

- next attempt number
- creating a running attempt
- marking provider call started
- storing provider receipt
- owning the stored started/receipt marker constants and JSON marker shape
- inspecting stale running attempts for recovery
- completing attempts as success, retry scheduled, failed, or reconnect needed

The stale recovery interface should return typed outcomes:

- receipt found
- provider call started without receipt
- no recovery signal

It does not own:

- publication status transitions
- publication events
- retry delay policy
- provider adapter calls

Verification should include direct ledger tests plus the existing queue processor tests.
The existing `getNextAttemptNumber` test seam should move from the queue processor to the ledger test surface.

### Issue 2: Early Preparation Policy

GitHub: https://github.com/oseni99/cmdsocial/issues/56

Tracker state: Closed, but not present on `main`.

Move early media preparation eligibility behind a worker-side policy.

The policy owns:

- preparation lead time
- media-kind eligibility
- provider/platform eligibility using lightweight claim data
- avoiding provider-specific hardcoding in Claim Eligibility

The policy should keep Claim Eligibility from knowing hardcoded provider lists such as Instagram, Threads, and Facebook video preparation rules.

### Issue 3: Claim Eligibility

GitHub: https://github.com/oseni99/cmdsocial/issues/57

Tracker state: Closed, but not present on `main`.

Extract claim eligibility and claiming into a deeper module.

The module owns:

- selecting publications that can be claimed now
- retry cooldown exclusion
- stale publishing reclaim
- one active claimed publication per Connected Account
- active publishing block per Connected Account
- claim/reclaim publication events
- returning claimed records with reasons

Claim reasons should distinguish at least:

- due for publish
- retry due
- eligible for early preparation
- stale publishing reclaim

Concurrency stays in `processDuePublications`.

### Issue 4: Scheduled Publication Delivery Lifecycle

GitHub: https://github.com/oseni99/cmdsocial/issues/58

Tracker state: Closed, but not present on `main`.

Extract post-claim delivery decisions into a deeper module.

The module owns:

- release back to scheduled if not due
- fail missed publish window
- prepare provider media early and return to scheduled
- publish prepared media
- publish normally
- retry retryable failures
- move reconnect-required failures to reconnect needed
- fail permanent or unexpected failures
- publication status updates
- publication events
- retry delay calculation
- provider adapter calls

The first refactor should preserve current transient-attempt behavior: release-before-due and early-preparation paths delete their running attempt rows instead of keeping attempt history.

`processDuePublications` should become orchestration: claim, deliver claimed records with configured concurrency, and summarize results.

### Issue 5: Worker Health Alignment

GitHub: https://github.com/oseni99/cmdsocial/issues/59

Tracker state: Closed, but the planned Claim Eligibility basis is not present on `main`.

Align worker health/read models with the same eligibility language after Claim Eligibility exists.

Health should distinguish:

- claimable now
- cooling down
- stale publishing
- blocked by active Connected Account delivery
- reconnect needed
- failed

## Decision Rule

Before changing worker architecture, ask:

Does this make Scheduled Publication Delivery safer, more observable, or easier to test through a small Interface?

If not, it belongs outside this epic.
