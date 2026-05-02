import assert from "node:assert/strict";
import test from "node:test";

import {
  buildWorkspaceNotifications,
  formatNotificationRelativeTime,
  getNotificationFilter,
} from "./notifications";

test("buildWorkspaceNotifications groups publishing, account, and invite follow-up for owners", () => {
  const notifications = buildWorkspaceNotifications({
    connectionsState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      items: [
        {
          id: 22,
          providerAuthorizationId: 12,
          platform: "linkedin",
          accountType: "linkedin_member",
          accountLabel: "Acme LinkedIn",
          platformHandle: null,
          platformDisplayName: null,
          platformAccountId: "acct_1",
          status: "reconnect_needed",
          authorizationStatus: "expired",
          tokenExpiresAt: null,
          lastValidatedAt: null,
          updatedAt: new Date("2026-04-29T12:00:00.000Z"),
          hasAccessToken: true,
          hasRefreshToken: true,
          metadata: {},
        },
      ],
      platformCards: [],
      summary: {
        totalConnections: 1,
        activeConnections: 0,
        needsAttention: 1,
        configuredPlatforms: 1,
      },
      primaryXConnection: null,
    } as any,
    publishingState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      summary: {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 2,
      },
      scheduler: {
        readyVariants: [],
        connectedAccounts: [],
      },
      items: [
        {
          id: 91,
          contentItemId: 12,
          contentItemTitle: "Launch post",
          variantPlatform: "linkedin",
          variantTitle: "Launch post",
          variantBody: "Body",
          scheduledFor: new Date("2026-04-29T15:00:00.000Z"),
          nextRetryAt: null,
          lastAttemptedAt: null,
          publishedAt: null,
          status: "failed",
          retryCount: 1,
          lastErrorCode: "timeout",
          lastErrorMessage: "Timeout",
          connectedAccountId: 22,
          connectionLabel: "Acme LinkedIn",
          connectionStatus: "reconnect_needed",
          authorizationStatus: "expired",
          externalPostId: null,
          latestAttempt: null,
          attemptCount: 1,
          recentEvents: [],
        },
        {
          id: 92,
          contentItemId: 12,
          contentItemTitle: "Launch post",
          variantPlatform: "x",
          variantTitle: "Launch post",
          variantBody: "Body",
          scheduledFor: new Date("2026-04-29T16:00:00.000Z"),
          nextRetryAt: null,
          lastAttemptedAt: null,
          publishedAt: null,
          status: "reconnect_needed",
          retryCount: 0,
          lastErrorCode: null,
          lastErrorMessage: null,
          connectedAccountId: 22,
          connectionLabel: "Acme X",
          connectionStatus: "reconnect_needed",
          authorizationStatus: "expired",
          externalPostId: null,
          latestAttempt: null,
          attemptCount: 0,
          recentEvents: [],
        },
      ],
    } as any,
    invitations: [
      {
        id: 11,
        invitedEmail: "soon@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "member",
        status: "pending",
        expiresAt: new Date("2026-04-30T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-23T12:00:00.000Z"),
      },
      {
        id: 12,
        invitedEmail: "late@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "viewer",
        status: "expired",
        expiresAt: new Date("2026-04-28T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    activityEvents: [
      {
        id: 51,
        workspaceId: 1,
        eventType: "invitation_accepted",
        actorUserId: 9,
        actorEmail: "editor@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: 19,
        metadata: {
          invitedEmail: "editor@example.com",
          role: "viewer",
        },
        createdAt: new Date("2026-04-29T11:50:00.000Z"),
      },
      {
        id: 52,
        workspaceId: 1,
        eventType: "member_added",
        actorUserId: 8,
        actorEmail: "owner@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: null,
        metadata: {
          memberEmail: "editor@example.com",
          role: "viewer",
        },
        createdAt: new Date("2026-04-29T11:52:00.000Z"),
      },
      {
        id: 53,
        workspaceId: 1,
        eventType: "member_role_changed",
        actorUserId: 8,
        actorEmail: "owner@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: null,
        metadata: {
          memberEmail: "editor@example.com",
          fromRole: "viewer",
          toRole: "member",
        },
        createdAt: new Date("2026-04-29T11:45:00.000Z"),
      },
    ],
    reviewItems: [
      {
        id: 201,
        updatedAt: new Date("2026-04-29T11:40:00.000Z"),
        reviewSummary: {
          readyForReviewCount: 2,
          waitingOnPlatforms: ["linkedin", "facebook"],
        },
      },
    ],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
  });

  assert.equal(notifications.items.length, 8);
  assert.equal(notifications.groups.length, 5);
  assert.equal(notifications.totalCount, 9);
  assert.equal(notifications.unreadCount, 8);
  assert.equal(notifications.resolvedCount, 0);
  assert.deepEqual(
    notifications.groups.map((group) => group.id),
    ["publishing", "accounts", "invites", "team", "review"],
  );
  assert.equal(
    notifications.groups.find((group) => group.id === "team")?.items[0]?.title,
    "2 team access changes",
  );
  assert.equal(
    notifications.groups.find((group) => group.id === "team")?.items[0]?.copy,
    "Review these recent access updates to confirm each teammate still has the right level of control.",
  );
  assert.equal(
    notifications.groups.find((group) => group.id === "review")?.items[0]?.copy,
    "Waiting on LinkedIn, Facebook before this post can be scheduled.",
  );
});

test("buildWorkspaceNotifications sorts active items by category, urgency, unread state, and recency", () => {
  const notifications = buildWorkspaceNotifications({
    connectionsState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      items: [
        {
          id: 22,
          providerAuthorizationId: 12,
          platform: "linkedin",
          accountType: "linkedin_member",
          accountLabel: "Acme LinkedIn",
          platformHandle: null,
          platformDisplayName: null,
          platformAccountId: "acct_1",
          status: "reconnect_needed",
          authorizationStatus: "expired",
          tokenExpiresAt: null,
          lastValidatedAt: null,
          updatedAt: new Date("2026-04-29T11:58:00.000Z"),
          hasAccessToken: true,
          hasRefreshToken: true,
          metadata: {},
        },
      ],
      platformCards: [],
      summary: {
        totalConnections: 1,
        activeConnections: 0,
        needsAttention: 1,
        configuredPlatforms: 1,
      },
      primaryXConnection: null,
    } as any,
    publishingState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      summary: {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 1,
      },
      scheduler: {
        readyVariants: [],
        connectedAccounts: [],
      },
      items: [
        {
          id: 91,
          contentItemId: 12,
          contentItemTitle: "Launch post",
          variantPlatform: "linkedin",
          variantTitle: "Launch post",
          variantBody: "Body",
          scheduledFor: new Date("2026-04-29T15:00:00.000Z"),
          nextRetryAt: null,
          lastAttemptedAt: null,
          publishedAt: null,
          status: "failed",
          retryCount: 1,
          lastErrorCode: "timeout",
          lastErrorMessage: "Timeout",
          connectedAccountId: 22,
          connectionLabel: "Acme LinkedIn",
          connectionStatus: "reconnect_needed",
          authorizationStatus: "expired",
          externalPostId: null,
          latestAttempt: null,
          attemptCount: 1,
          recentEvents: [],
        },
      ],
    } as any,
    invitations: [
      {
        id: 11,
        invitedEmail: "soon@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "member",
        status: "pending",
        expiresAt: new Date("2026-04-30T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-23T12:00:00.000Z"),
      },
      {
        id: 12,
        invitedEmail: "late@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "viewer",
        status: "expired",
        expiresAt: new Date("2026-04-28T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    activityEvents: [
      {
        id: 52,
        workspaceId: 1,
        eventType: "member_added",
        actorUserId: 8,
        actorEmail: "owner@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: null,
        metadata: {
          memberEmail: "editor@example.com",
          role: "viewer",
        },
        createdAt: new Date("2026-04-29T11:59:00.000Z"),
      },
      {
        id: 53,
        workspaceId: 1,
        eventType: "member_role_changed",
        actorUserId: 8,
        actorEmail: "owner@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: null,
        metadata: {
          memberEmail: "editor@example.com",
          fromRole: "viewer",
          toRole: "member",
        },
        createdAt: new Date("2026-04-29T11:45:00.000Z"),
      },
    ],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
    notificationStates: [
      {
        notificationKey: "invites-expired:will-be-replaced",
        notificationKind: "invites-expired",
        readAt: new Date("2026-04-29T12:01:00.000Z"),
        resolvedAt: null,
      },
    ],
  });

  const expiredInvite = notifications.items.find((item) => item.notificationKind === "invites-expired");
  assert.ok(expiredInvite);

  const withReadState = buildWorkspaceNotifications({
    connectionsState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      items: [
        {
          id: 22,
          providerAuthorizationId: 12,
          platform: "linkedin",
          accountType: "linkedin_member",
          accountLabel: "Acme LinkedIn",
          platformHandle: null,
          platformDisplayName: null,
          platformAccountId: "acct_1",
          status: "reconnect_needed",
          authorizationStatus: "expired",
          tokenExpiresAt: null,
          lastValidatedAt: null,
          updatedAt: new Date("2026-04-29T11:58:00.000Z"),
          hasAccessToken: true,
          hasRefreshToken: true,
          metadata: {},
        },
      ],
      platformCards: [],
      summary: {
        totalConnections: 1,
        activeConnections: 0,
        needsAttention: 1,
        configuredPlatforms: 1,
      },
      primaryXConnection: null,
    } as any,
    publishingState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      summary: {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 1,
      },
      scheduler: {
        readyVariants: [],
        connectedAccounts: [],
      },
      items: [
        {
          id: 91,
          contentItemId: 12,
          contentItemTitle: "Launch post",
          variantPlatform: "linkedin",
          variantTitle: "Launch post",
          variantBody: "Body",
          scheduledFor: new Date("2026-04-29T15:00:00.000Z"),
          nextRetryAt: null,
          lastAttemptedAt: null,
          publishedAt: null,
          status: "failed",
          retryCount: 1,
          lastErrorCode: "timeout",
          lastErrorMessage: "Timeout",
          connectedAccountId: 22,
          connectionLabel: "Acme LinkedIn",
          connectionStatus: "reconnect_needed",
          authorizationStatus: "expired",
          externalPostId: null,
          latestAttempt: null,
          attemptCount: 1,
          recentEvents: [],
        },
      ],
    } as any,
    invitations: [
      {
        id: 11,
        invitedEmail: "soon@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "member",
        status: "pending",
        expiresAt: new Date("2026-04-30T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-23T12:00:00.000Z"),
      },
      {
        id: 12,
        invitedEmail: "late@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "viewer",
        status: "expired",
        expiresAt: new Date("2026-04-28T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    activityEvents: [
      {
        id: 52,
        workspaceId: 1,
        eventType: "member_role_changed",
        actorUserId: 8,
        actorEmail: "owner@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: null,
        metadata: {
          memberEmail: "editor@example.com",
          fromRole: "viewer",
          toRole: "member",
        },
        createdAt: new Date("2026-04-29T11:45:00.000Z"),
      },
    ],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
    notificationStates: [
      {
        notificationKey: expiredInvite.notificationKey,
        notificationKind: expiredInvite.notificationKind,
        readAt: new Date("2026-04-29T12:01:00.000Z"),
        resolvedAt: null,
      },
    ],
  });

  assert.deepEqual(
    withReadState.items.map((item) => item.notificationKind),
    [
      "publications-failed",
      "accounts-reconnect",
      "invites-expiring",
      "invites-expired",
      "team-changes",
    ],
  );
  assert.equal(
    withReadState.items.find((item) => item.notificationKind === "team-changes")?.copy,
    "editor@example.com now has member access.",
  );
});

test("buildWorkspaceNotifications moves resolved items out of the active feed", () => {
  const baseNotifications = buildWorkspaceNotifications({
    connectionsState: {
      status: "empty",
      message: "No accounts",
    } as any,
    publishingState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      summary: {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 1,
      },
      scheduler: {
        readyVariants: [],
        connectedAccounts: [],
      },
      items: [
        {
          id: 91,
          contentItemId: 12,
          contentItemTitle: "Launch post",
          variantPlatform: "linkedin",
          variantTitle: "Launch post",
          variantBody: "Body",
          scheduledFor: new Date("2026-04-29T15:00:00.000Z"),
          nextRetryAt: null,
          lastAttemptedAt: null,
          publishedAt: null,
          status: "failed",
          retryCount: 1,
          lastErrorCode: "timeout",
          lastErrorMessage: "Timeout",
          connectedAccountId: 22,
          connectionLabel: "Acme LinkedIn",
          connectionStatus: "reconnect_needed",
          authorizationStatus: "expired",
          externalPostId: null,
          latestAttempt: null,
          attemptCount: 1,
          recentEvents: [],
        },
      ],
    } as any,
    invitations: [],
    activityEvents: [],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
  });

  const firstItem = baseNotifications.items[0];

  assert.ok(firstItem);

  const notifications = buildWorkspaceNotifications({
    connectionsState: { status: "empty", message: "No accounts" } as any,
    publishingState: {
      status: "ready",
      workspace: {
        id: 1,
        name: "Acme Studio",
        role: "owner",
        currentUserId: 8,
        membershipId: 4,
        ownerName: "Owner",
        ownerEmail: "owner@example.com",
      },
      summary: {
        dueNow: 0,
        scheduled: 0,
        published: 0,
        failed: 1,
      },
      scheduler: {
        readyVariants: [],
        connectedAccounts: [],
      },
      items: [
        {
          id: 91,
          contentItemId: 12,
          contentItemTitle: "Launch post",
          variantPlatform: "linkedin",
          variantTitle: "Launch post",
          variantBody: "Body",
          scheduledFor: new Date("2026-04-29T15:00:00.000Z"),
          nextRetryAt: null,
          lastAttemptedAt: null,
          publishedAt: null,
          status: "failed",
          retryCount: 1,
          lastErrorCode: "timeout",
          lastErrorMessage: "Timeout",
          connectedAccountId: 22,
          connectionLabel: "Acme LinkedIn",
          connectionStatus: "reconnect_needed",
          authorizationStatus: "expired",
          externalPostId: null,
          latestAttempt: null,
          attemptCount: 1,
          recentEvents: [],
        },
      ],
    } as any,
    invitations: [],
    activityEvents: [],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
    notificationStates: [
      {
        notificationKey: firstItem.notificationKey,
        notificationKind: firstItem.notificationKind,
        readAt: new Date("2026-04-29T12:05:00.000Z"),
        resolvedAt: new Date("2026-04-29T12:10:00.000Z"),
      },
    ],
  });

  assert.equal(notifications.items.length, 0);
  assert.equal(notifications.resolvedItems.length, 1);
  assert.equal(notifications.totalCount, 0);
  assert.equal(notifications.resolvedCount, 1);
});

test("buildWorkspaceNotifications sorts resolved items by resolved time within category order", () => {
  const baseNotifications = buildWorkspaceNotifications({
    connectionsState: { status: "empty", message: "No accounts" } as any,
    publishingState: { status: "empty", message: "No publications" } as any,
    invitations: [
      {
        id: 11,
        invitedEmail: "soon@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "member",
        status: "pending",
        expiresAt: new Date("2026-04-30T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-23T12:00:00.000Z"),
      },
      {
        id: 12,
        invitedEmail: "late@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "viewer",
        status: "expired",
        expiresAt: new Date("2026-04-28T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    activityEvents: [],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
  });

  const expiringItem = baseNotifications.items.find(
    (item) => item.notificationKind === "invites-expiring",
  );
  const expiredItem = baseNotifications.items.find(
    (item) => item.notificationKind === "invites-expired",
  );

  assert.ok(expiringItem);
  assert.ok(expiredItem);

  const notifications = buildWorkspaceNotifications({
    connectionsState: { status: "empty", message: "No accounts" } as any,
    publishingState: { status: "empty", message: "No publications" } as any,
    invitations: [
      {
        id: 11,
        invitedEmail: "soon@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "member",
        status: "pending",
        expiresAt: new Date("2026-04-30T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-23T12:00:00.000Z"),
      },
      {
        id: 12,
        invitedEmail: "late@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "viewer",
        status: "expired",
        expiresAt: new Date("2026-04-28T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    activityEvents: [],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "owner",
    notificationStates: [
      {
        notificationKey: expiredItem.notificationKey,
        notificationKind: expiredItem.notificationKind,
        readAt: new Date("2026-04-29T12:01:00.000Z"),
        resolvedAt: new Date("2026-04-29T12:10:00.000Z"),
      },
      {
        notificationKey: expiringItem.notificationKey,
        notificationKind: expiringItem.notificationKind,
        readAt: new Date("2026-04-29T12:02:00.000Z"),
        resolvedAt: new Date("2026-04-29T12:12:00.000Z"),
      },
    ],
  });

  assert.deepEqual(
    notifications.resolvedItems.map((item) => item.notificationKind),
    ["invites-expiring", "invites-expired"],
  );
});

test("buildWorkspaceNotifications hides invite follow-up from non-owners", () => {
  const notifications = buildWorkspaceNotifications({
    connectionsState: { status: "empty", message: "No accounts" } as any,
    publishingState: { status: "empty", message: "No publications" } as any,
    invitations: [
      {
        id: 11,
        invitedEmail: "soon@example.com",
        invitedByEmail: "owner@example.com",
        invitedByDisplayName: "Owner",
        role: "member",
        status: "expired",
        expiresAt: new Date("2026-04-28T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    activityEvents: [
      {
        id: 52,
        workspaceId: 1,
        eventType: "member_added",
        actorUserId: 8,
        actorEmail: "owner@example.com",
        subjectUserId: 9,
        subjectEmail: "editor@example.com",
        invitationId: null,
        metadata: {
          memberEmail: "editor@example.com",
          role: "viewer",
        },
        createdAt: new Date("2026-04-29T11:45:00.000Z"),
      },
    ],
    now: new Date("2026-04-29T12:00:00.000Z"),
    workspaceRole: "member",
  });

  assert.equal(notifications.items.length, 0);
  assert.equal(notifications.totalCount, 0);
});

test("getNotificationFilter narrows unsupported values back to all", () => {
  assert.equal(getNotificationFilter("publishing"), "publishing");
  assert.equal(getNotificationFilter("review"), "review");
  assert.equal(getNotificationFilter("oops"), "all");
  assert.equal(getNotificationFilter(undefined), "all");
});

test("formatNotificationRelativeTime renders past and future labels compactly", () => {
  const now = new Date("2026-04-29T12:00:00.000Z");

  assert.equal(
    formatNotificationRelativeTime(now, new Date("2026-04-29T10:00:00.000Z")),
    "2h ago",
  );
  assert.equal(
    formatNotificationRelativeTime(now, new Date("2026-04-30T12:00:00.000Z")),
    "in 1d",
  );
});
