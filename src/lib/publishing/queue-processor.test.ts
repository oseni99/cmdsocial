import assert from "node:assert/strict";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  publicationEvents,
  publicationMedia,
  providerAuthorizations,
  publications,
  publishAttempts,
  variants,
} from "@/lib/db/schema";
import { getNextAttemptNumber, processDuePublications } from "./queue-processor";

test.after(async () => {
  await globalThis.__cmdSocialSql?.end({ timeout: 0 });
  globalThis.__cmdSocialSql = undefined;
  globalThis.__cmdSocialDb = undefined;
});

test("starts at attempt one when no attempt history exists yet", () => {
  assert.equal(
    getNextAttemptNumber({
      retryCount: 0,
      latestAttemptNumber: null,
    }),
    1,
  );
});

test("moves forward from existing attempt history even if retryCount stayed at zero", () => {
  assert.equal(
    getNextAttemptNumber({
      retryCount: 0,
      latestAttemptNumber: 1,
    }),
    2,
  );
});

test("stays monotonic when retryCount and attempt history are both present", () => {
  assert.equal(
    getNextAttemptNumber({
      retryCount: 2,
      latestAttemptNumber: 3,
    }),
    4,
  );
});

test("recovers a stale publishing row from a stored publish receipt without creating a second external publish attempt", async () => {
  const db = getDb();
  const prefix = `test-publish-receipt-${Date.now()}`;
  const staleStartedAt = new Date(Date.now() - 20 * 60 * 1000);
  const scheduledFor = new Date(Date.now() - 21 * 60 * 1000);
  const externalPostId = `${prefix}-external-post`;

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "instagram",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "instagram",
        accountType: "instagram_business",
        platformAccountId: `${prefix}-platform-account`,
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {
          pageAccessToken: "test-page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "publishing",
        processingStartedAt: staleStartedAt,
        processingWorkerId: `${prefix}-stale-worker`,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publishAttempts).values({
      publicationId,
      attemptNumber: 1,
      result: "running",
      workerId: `${prefix}-stale-worker`,
      startedAt: staleStartedAt,
      platformResponse: {
        cmdSocialPublishReceipt: true,
        externalPostId,
        providerResponse: {
          mock: true,
          recovered: true,
        },
      },
    });

    const summary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-recovery-worker`,
      concurrency: 1,
    });

    const recoveredPublicationRows = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
        processingStartedAt: publications.processingStartedAt,
        processingWorkerId: publications.processingWorkerId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    const recoveredAttemptRows = await db
      .select({
        attemptNumber: publishAttempts.attemptNumber,
        result: publishAttempts.result,
        platformResponse: publishAttempts.platformResponse,
        finishedAt: publishAttempts.finishedAt,
      })
      .from(publishAttempts)
      .where(eq(publishAttempts.publicationId, publicationId));

    assert.equal(summary.claimed, 1);
    assert.equal(summary.published, 1);
    assert.equal(summary.results[0]?.result, "published");
    assert.match(summary.results[0]?.message ?? "", /Recovered/i);
    assert.equal(recoveredPublicationRows[0]?.status, "published");
    assert.equal(recoveredPublicationRows[0]?.externalPostId, externalPostId);
    assert.equal(recoveredPublicationRows[0]?.processingStartedAt, null);
    assert.equal(recoveredPublicationRows[0]?.processingWorkerId, null);
    assert.equal(recoveredAttemptRows.length, 1);
    assert.equal(recoveredAttemptRows[0]?.attemptNumber, 1);
    assert.equal(recoveredAttemptRows[0]?.result, "success");
    assert.ok(recoveredAttemptRows[0]?.finishedAt);
    assert.deepEqual(recoveredAttemptRows[0]?.platformResponse, {
      cmdSocialPublishReceipt: true,
      externalPostId,
      providerResponse: {
        mock: true,
        recovered: true,
      },
    });
  } finally {
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("fails safe on a stale publishing row that already crossed the provider-call boundary without a stored receipt", async () => {
  const db = getDb();
  const prefix = `test-publish-started-${Date.now()}`;
  const staleStartedAt = new Date(Date.now() - 20 * 60 * 1000);
  const scheduledFor = new Date(Date.now() - 21 * 60 * 1000);
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = async () => {
    fetchCalls += 1;

    return new Response(JSON.stringify({ id: `${prefix}-facebook-post` }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-platform-account`,
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {
          pageAccessToken: "test-page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "publishing",
        processingStartedAt: staleStartedAt,
        processingWorkerId: `${prefix}-stale-worker`,
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publishAttempts).values({
      publicationId,
      attemptNumber: 1,
      result: "running",
      workerId: `${prefix}-stale-worker`,
      startedAt: staleStartedAt,
      platformResponse: {
        cmdSocialPublishStarted: true,
        publishKey: `${prefix}-publish-key`,
        workerId: `${prefix}-stale-worker`,
        startedAt: staleStartedAt.toISOString(),
      },
    });

    const summary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-recovery-worker`,
      concurrency: 1,
    });

    const recoveredPublicationRows = await db
      .select({
        status: publications.status,
        lastErrorCode: publications.lastErrorCode,
        lastErrorMessage: publications.lastErrorMessage,
        processingStartedAt: publications.processingStartedAt,
        processingWorkerId: publications.processingWorkerId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    const recoveredAttemptRows = await db
      .select({
        attemptNumber: publishAttempts.attemptNumber,
        result: publishAttempts.result,
        errorCode: publishAttempts.errorCode,
        platformResponse: publishAttempts.platformResponse,
        finishedAt: publishAttempts.finishedAt,
      })
      .from(publishAttempts)
      .where(eq(publishAttempts.publicationId, publicationId));

    assert.equal(fetchCalls, 0);
    assert.equal(summary.claimed, 1);
    assert.equal(summary.failed, 1);
    assert.equal(summary.results[0]?.result, "failed");
    assert.match(summary.results[0]?.message ?? "", /avoid creating a duplicate external post/i);
    assert.equal(recoveredPublicationRows[0]?.status, "failed");
    assert.equal(recoveredPublicationRows[0]?.lastErrorCode, "publish_outcome_unknown");
    assert.match(recoveredPublicationRows[0]?.lastErrorMessage ?? "", /duplicate external post/i);
    assert.equal(recoveredPublicationRows[0]?.processingStartedAt, null);
    assert.equal(recoveredPublicationRows[0]?.processingWorkerId, null);
    assert.equal(recoveredAttemptRows.length, 1);
    assert.equal(recoveredAttemptRows[0]?.attemptNumber, 1);
    assert.equal(recoveredAttemptRows[0]?.result, "failed");
    assert.equal(recoveredAttemptRows[0]?.errorCode, "publish_outcome_unknown");
    assert.ok(recoveredAttemptRows[0]?.finishedAt);
    assert.deepEqual(recoveredAttemptRows[0]?.platformResponse, {
      cmdSocialPublishStarted: true,
      publishKey: `${prefix}-publish-key`,
      workerId: `${prefix}-stale-worker`,
      startedAt: staleStartedAt.toISOString(),
    });
  } finally {
    globalThis.fetch = originalFetch;
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("fails a stale scheduled publication instead of publishing it after the grace window", async () => {
  const db = getDb();
  const prefix = `test-stale-sla-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 12 * 60 * 1000);
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = async () => {
    fetchCalls += 1;

    return new Response(JSON.stringify({ id: `${prefix}-facebook-post` }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-platform-account`,
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {
          pageAccessToken: "test-page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "scheduled",
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    const summary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-worker`,
      concurrency: 1,
    });

    const publicationStateRows = await db
      .select({
        status: publications.status,
        lastErrorCode: publications.lastErrorCode,
        lastErrorMessage: publications.lastErrorMessage,
        externalPostId: publications.externalPostId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.equal(fetchCalls, 0);
    assert.equal(summary.claimed, 1);
    assert.equal(summary.failed, 1);
    assert.equal(summary.results[0]?.result, "failed");
    assert.equal(publicationStateRows[0]?.status, "failed");
    assert.equal(publicationStateRows[0]?.lastErrorCode, "missed_publish_window");
    assert.match(publicationStateRows[0]?.lastErrorMessage ?? "", /stopped instead of posting late/i);
    assert.equal(publicationStateRows[0]?.externalPostId, null);
  } finally {
    globalThis.fetch = originalFetch;
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("records publication events for worker claim and publish success transitions", async () => {
  const db = getDb();
  const prefix = `test-publication-events-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 2 * 60 * 1000);
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ id: `${prefix}-facebook-post` }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: null,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-platform-account`,
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {
          pageAccessToken: "test-page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor,
        status: "scheduled",
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await processDuePublications({
      limit: 10,
      workerId: `${prefix}-worker`,
      concurrency: 1,
    });

    const eventRows = await db
      .select({
        fromStatus: publicationEvents.fromStatus,
        toStatus: publicationEvents.toStatus,
        reasonCode: publicationEvents.reasonCode,
        actorType: publicationEvents.actorType,
      })
      .from(publicationEvents)
      .where(eq(publicationEvents.publicationId, publicationId))
      .orderBy(publicationEvents.id);

    assert.deepEqual(
      eventRows.map((row) => ({
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        reasonCode: row.reasonCode,
        actorType: row.actorType,
      })),
      [
        {
          fromStatus: "scheduled",
          toStatus: "publishing",
          reasonCode: "worker_claimed_publication",
          actorType: "worker",
        },
        {
          fromStatus: "publishing",
          toStatus: "published",
          reasonCode: "publication_published",
          actorType: "worker",
        },
      ],
    );
  } finally {
    globalThis.fetch = originalFetch;
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("processes only one due publication at a time for the same connected account", async () => {
  const db = getDb();
  const prefix = `test-account-throttle-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 2 * 60 * 1000);
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = async () => {
    fetchCalls += 1;

    return new Response(JSON.stringify({ id: `${prefix}-facebook-post` }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const contentRows = await db
    .insert(contentItems)
    .values([
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} first content body`,
        stage: "ready",
      },
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} second content body`,
        stage: "ready",
      },
    ])
    .returning({ id: contentItems.id });
  const contentItemIds = contentRows.map((row) => row.id);

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values([
        {
          contentItemId: contentItemIds[0],
          platform: "facebook",
          title: null,
          body: `${prefix} first body`,
          status: "ready",
          validationIssues: [],
        },
        {
          contentItemId: contentItemIds[1],
          platform: "facebook",
          title: null,
          body: `${prefix} second body`,
          status: "ready",
          validationIssues: [],
        },
      ])
      .returning({ id: variants.id });

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: `${prefix}-platform-account`,
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {
          pageAccessToken: "test-page-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    await db
      .insert(publications)
      .values([
        {
          variantId: variantRows[0].id,
          connectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} first body`,
          scheduledFor,
          status: "scheduled",
        },
        {
          variantId: variantRows[1].id,
          connectedAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} second body`,
          scheduledFor,
          status: "scheduled",
        },
      ])
      .returning({ id: publications.id });

    const summary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-worker`,
      concurrency: 3,
    });

    const processedPublicationIds = summary.results.map((result) => result.publicationId);
    const publicationStateRows = await db
      .select({
        id: publications.id,
        status: publications.status,
        externalPostId: publications.externalPostId,
      })
      .from(publications)
      .where(eq(publications.connectedAccountId, connectedAccountId));

    assert.equal(summary.claimed, 1);
    assert.equal(summary.results.length, 1);
    assert.equal(processedPublicationIds.length, 1);
    assert.equal(fetchCalls, 1);

    const processedRow = publicationStateRows.find((row) => processedPublicationIds.includes(row.id));
    const unprocessedRow = publicationStateRows.find((row) => !processedPublicationIds.includes(row.id));

    assert.ok(processedRow);
    assert.equal(processedRow.status, "published");
    assert.ok(processedRow.externalPostId);
    assert.ok(unprocessedRow);
    assert.equal(unprocessedRow.status, "scheduled");
    assert.equal(unprocessedRow.externalPostId, null);
  } finally {
    globalThis.fetch = originalFetch;
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(inArray(contentItems.id, contentItemIds));
  }
});

test("prepares an Instagram video publication before its scheduled time and publishes it when due", async () => {
  const db = getDb();
  const prefix = `test-instagram-prepare-${Date.now()}`;
  const originalFetch = globalThis.fetch;
  const originalMetaAppUrl = process.env.META_APP_URL;
  const originalMetaAppSecret = process.env.META_APP_SECRET;
  const initialScheduledFor = new Date(Date.now() + 4 * 60 * 1000);
  const dueScheduledFor = new Date(Date.now() - 60 * 1000);
  const calls: Array<{ method: string; url: string }> = [];
  let phase: "prepare" | "publish" = "prepare";

  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    calls.push({ method, url });

    if (
      phase === "prepare"
      && method === "POST"
      && url === "https://graph.instagram.com/v23.0/ig-user-123/media"
    ) {
      return new Response(JSON.stringify({ id: "ig-prepared-container-123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      phase === "prepare"
      && method === "GET"
      && url.includes("/ig-prepared-container-123?fields=status_code")
    ) {
      return new Response(
        JSON.stringify({
          id: "ig-prepared-container-123",
          status_code: "FINISHED",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (
      phase === "publish"
      && method === "POST"
      && url === "https://graph.instagram.com/v23.0/ig-user-123/media_publish"
    ) {
      return new Response(JSON.stringify({ id: "ig-post-456" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    throw new Error(`Unexpected fetch call during ${phase}: ${method} ${url}`);
  };

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: `${prefix} title`,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "meta-user-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "instagram",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "instagram",
        accountType: "instagram_business",
        platformAccountId: "ig-user-123",
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {},
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor: initialScheduledFor,
        status: "scheduled",
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publicationMedia).values({
      publicationId,
      kind: "video",
      storageKey: `${prefix}/video.mp4`,
      originalFilename: "video.mp4",
      mimeType: "video/mp4",
      byteSize: 2048,
      width: 1080,
      height: 1920,
      durationSeconds: 15,
      metadata: {},
      sortOrder: 0,
    });

    const prepareSummary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-prepare-worker`,
      concurrency: 1,
    });

    const preparedPublicationRows = await db
      .select({
        status: publications.status,
        preparedAt: publications.preparedAt,
        publicationPreparation: publications.publicationPreparation,
        externalPostId: publications.externalPostId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    const attemptsAfterPrepare = await db
      .select({
        id: publishAttempts.id,
      })
      .from(publishAttempts)
      .where(eq(publishAttempts.publicationId, publicationId));

    assert.equal(prepareSummary.claimed, 1);
    assert.equal(prepareSummary.skipped, 1);
    assert.equal(prepareSummary.results[0]?.result, "skipped");
    assert.match(prepareSummary.results[0]?.message ?? "", /Prepared provider media/i);
    assert.equal(preparedPublicationRows[0]?.status, "scheduled");
    assert.equal(preparedPublicationRows[0]?.externalPostId, null);
    assert.ok(preparedPublicationRows[0]?.preparedAt);
    assert.deepEqual(preparedPublicationRows[0]?.publicationPreparation, {
      mode: "prepared_container",
      creationId: "ig-prepared-container-123",
      createContainer: {
        id: "ig-prepared-container-123",
      },
    });
    assert.equal(attemptsAfterPrepare.length, 0);
    assert.deepEqual(
      calls.map((call) => [call.method, call.url]),
      [
        ["POST", "https://graph.instagram.com/v23.0/ig-user-123/media"],
        ["GET", "https://graph.instagram.com/v23.0/ig-prepared-container-123?fields=status_code&access_token=meta-user-access-token"],
      ],
    );

    phase = "publish";
    await db
      .update(publications)
      .set({
        scheduledFor: dueScheduledFor,
        updatedAt: new Date(),
      })
      .where(eq(publications.id, publicationId));

    const publishSummary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-publish-worker`,
      concurrency: 1,
    });

    const publishedPublicationRows = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
        publishedAt: publications.publishedAt,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    const attemptsAfterPublish = await db
      .select({
        attemptNumber: publishAttempts.attemptNumber,
        result: publishAttempts.result,
      })
      .from(publishAttempts)
      .where(eq(publishAttempts.publicationId, publicationId));

    assert.equal(publishSummary.claimed, 1);
    assert.equal(publishSummary.published, 1);
    assert.equal(publishSummary.results[0]?.result, "published");
    assert.equal(publishedPublicationRows[0]?.status, "published");
    assert.equal(publishedPublicationRows[0]?.externalPostId, "ig-post-456");
    assert.ok(publishedPublicationRows[0]?.publishedAt);
    assert.deepEqual(attemptsAfterPublish, [
      {
        attemptNumber: 1,
        result: "success",
      },
    ]);
    assert.deepEqual(
      calls.map((call) => [call.method, call.url]),
      [
        ["POST", "https://graph.instagram.com/v23.0/ig-user-123/media"],
        ["GET", "https://graph.instagram.com/v23.0/ig-prepared-container-123?fields=status_code&access_token=meta-user-access-token"],
        ["POST", "https://graph.instagram.com/v23.0/ig-user-123/media_publish"],
      ],
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalMetaAppUrl === undefined) {
      delete process.env.META_APP_URL;
    } else {
      process.env.META_APP_URL = originalMetaAppUrl;
    }

    if (originalMetaAppSecret === undefined) {
      delete process.env.META_APP_SECRET;
    } else {
      process.env.META_APP_SECRET = originalMetaAppSecret;
    }

    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("prepares a Threads video publication before its scheduled time and publishes it when due", async () => {
  const db = getDb();
  const prefix = `test-threads-prepare-${Date.now()}`;
  const originalFetch = globalThis.fetch;
  const originalThreadsAppUrl = process.env.THREADS_APP_URL;
  const originalThreadsAppSecret = process.env.THREADS_APP_SECRET;
  const initialScheduledFor = new Date(Date.now() + 4 * 60 * 1000);
  const dueScheduledFor = new Date(Date.now() - 60 * 1000);
  const calls: Array<{ method: string; url: string }> = [];
  let phase: "prepare" | "publish" = "prepare";

  process.env.THREADS_APP_URL = "https://example.ngrok-free.app";
  process.env.THREADS_APP_SECRET = "threads-secret";

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    calls.push({ method, url });

    if (
      phase === "prepare"
      && method === "POST"
      && url.startsWith("https://graph.threads.net/me/threads?")
    ) {
      return new Response(JSON.stringify({ id: "threads-prepared-container-123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      phase === "prepare"
      && method === "GET"
      && url === "https://graph.threads.net/threads-prepared-container-123?fields=status%2Cerror_message&access_token=threads-access-token"
    ) {
      return new Response(
        JSON.stringify({
          id: "threads-prepared-container-123",
          status: "FINISHED",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (
      phase === "publish"
      && method === "POST"
      && url === "https://graph.threads.net/me/threads_publish?creation_id=threads-prepared-container-123"
    ) {
      return new Response(JSON.stringify({ id: "threads-post-456" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    throw new Error(`Unexpected fetch call during ${phase}: ${method} ${url}`);
  };

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: `${prefix} title`,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "threads",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "threads-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "threads",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "threads",
        accountType: "threads_profile",
        platformAccountId: "threads-user-123",
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {},
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor: initialScheduledFor,
        status: "scheduled",
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publicationMedia).values({
      publicationId,
      kind: "video",
      storageKey: `${prefix}/video.mp4`,
      originalFilename: "video.mp4",
      mimeType: "video/mp4",
      byteSize: 2048,
      width: 1080,
      height: 1920,
      durationSeconds: 15,
      metadata: {},
      sortOrder: 0,
    });

    const prepareSummary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-prepare-worker`,
      concurrency: 1,
    });

    const preparedPublicationRows = await db
      .select({
        status: publications.status,
        preparedAt: publications.preparedAt,
        publicationPreparation: publications.publicationPreparation,
        externalPostId: publications.externalPostId,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.equal(prepareSummary.claimed, 1);
    assert.equal(prepareSummary.skipped, 1);
    assert.equal(prepareSummary.results[0]?.result, "skipped");
    assert.equal(preparedPublicationRows[0]?.status, "scheduled");
    assert.equal(preparedPublicationRows[0]?.externalPostId, null);
    assert.ok(preparedPublicationRows[0]?.preparedAt);
    assert.deepEqual(preparedPublicationRows[0]?.publicationPreparation, {
      mode: "prepared_container",
      containerId: "threads-prepared-container-123",
      container: {
        id: "threads-prepared-container-123",
      },
    });

    phase = "publish";
    await db
      .update(publications)
      .set({
        scheduledFor: dueScheduledFor,
        updatedAt: new Date(),
      })
      .where(eq(publications.id, publicationId));

    const publishSummary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-publish-worker`,
      concurrency: 1,
    });

    const publishedPublicationRows = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
        publishedAt: publications.publishedAt,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.equal(publishSummary.claimed, 1);
    assert.equal(publishSummary.published, 1);
    assert.equal(publishSummary.results[0]?.result, "published");
    assert.equal(publishedPublicationRows[0]?.status, "published");
    assert.equal(publishedPublicationRows[0]?.externalPostId, "threads-post-456");
    assert.ok(publishedPublicationRows[0]?.publishedAt);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalThreadsAppUrl === undefined) {
      delete process.env.THREADS_APP_URL;
    } else {
      process.env.THREADS_APP_URL = originalThreadsAppUrl;
    }

    if (originalThreadsAppSecret === undefined) {
      delete process.env.THREADS_APP_SECRET;
    } else {
      process.env.THREADS_APP_SECRET = originalThreadsAppSecret;
    }

    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("prepares a Facebook video publication before its scheduled time and publishes it when due", async () => {
  const db = getDb();
  const prefix = `test-facebook-prepare-${Date.now()}`;
  const originalFetch = globalThis.fetch;
  const originalMetaAppUrl = process.env.META_APP_URL;
  const originalMetaAppSecret = process.env.META_APP_SECRET;
  const initialScheduledFor = new Date(Date.now() + 4 * 60 * 1000);
  const dueScheduledFor = new Date(Date.now() - 60 * 1000);
  let phase: "prepare" | "publish" = "prepare";

  process.env.META_APP_URL = "https://example.ngrok-free.app";
  process.env.META_APP_SECRET = "meta-secret";

  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedUrl = new URL(url);

    if (
      phase === "prepare"
      && url === "https://graph.facebook.com/v23.0/me/video_reels?access_token=page-access-token&upload_phase=start"
    ) {
      return new Response(
        JSON.stringify({
          video_id: "fb-video-prepared-123",
          upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (
      phase === "prepare"
      && url === "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123"
    ) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      phase === "publish"
      && parsedUrl.origin === "https://graph.facebook.com"
      && parsedUrl.pathname === "/v23.0/me/video_reels"
      && parsedUrl.searchParams.get("access_token") === "page-access-token"
      && parsedUrl.searchParams.get("video_id") === "fb-video-prepared-123"
      && parsedUrl.searchParams.get("upload_phase") === "finish"
      && parsedUrl.searchParams.get("video_state") === "PUBLISHED"
      && parsedUrl.searchParams.get("description") === `${prefix} body`
    ) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      phase === "publish"
      && url === "https://graph.facebook.com/v23.0/fb-video-prepared-123?fields=status&access_token=page-access-token"
    ) {
      return new Response(
        JSON.stringify({
          id: "fb-video-prepared-123",
          status: {
            video_status: "published",
            uploading_phase: { status: "complete" },
            processing_phase: { status: "complete" },
            publishing_phase: { status: "complete" },
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected fetch call during ${phase}: ${method} ${url}`);
  };

  const contentRows = await db
    .insert(contentItems)
    .values({
      workspaceId: 1,
      title: `${prefix} title`,
      body: `${prefix} body`,
      stage: "ready",
    })
    .returning({ id: contentItems.id });
  const contentItemId = contentRows[0].id;

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "meta-user-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values({
        contentItemId,
        platform: "facebook",
        title: null,
        body: `${prefix} body`,
        status: "ready",
        validationIssues: [],
      })
      .returning({ id: variants.id });
    const variantId = variantRows[0].id;

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values({
        workspaceId: 1,
        providerAuthorizationId: authorizationId,
        platform: "facebook",
        accountType: "facebook_page",
        platformAccountId: "page-123",
        userLabel: `${prefix}-label`,
        status: "active",
        metadata: {
          pageAccessToken: "page-access-token",
        },
      })
      .returning({ id: connectedAccounts.id });
    const connectedAccountId = connectedAccountRows[0].id;

    const publicationRows = await db
      .insert(publications)
      .values({
        variantId,
        connectedAccountId,
        titleSnapshot: null,
        bodySnapshot: `${prefix} body`,
        scheduledFor: initialScheduledFor,
        status: "scheduled",
      })
      .returning({ id: publications.id });
    const publicationId = publicationRows[0].id;

    await db.insert(publicationMedia).values({
      publicationId,
      kind: "video",
      storageKey: `${prefix}/video.mp4`,
      originalFilename: "video.mp4",
      mimeType: "video/mp4",
      byteSize: 2048,
      width: 1080,
      height: 1920,
      durationSeconds: 15,
      metadata: {},
      sortOrder: 0,
    });

    const prepareSummary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-prepare-worker`,
      concurrency: 1,
    });

    const preparedPublicationRows = await db
      .select({
        status: publications.status,
        preparedAt: publications.preparedAt,
        publicationPreparation: publications.publicationPreparation,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.equal(prepareSummary.claimed, 1);
    assert.equal(prepareSummary.skipped, 1);
    assert.equal(preparedPublicationRows[0]?.status, "scheduled");
    assert.ok(preparedPublicationRows[0]?.preparedAt);
    assert.deepEqual(preparedPublicationRows[0]?.publicationPreparation, {
      mode: "prepared_video",
      videoId: "fb-video-prepared-123",
      createReel: {
        video_id: "fb-video-prepared-123",
        upload_url: "https://rupload.facebook.com/video-upload/v23.0/fb-video-prepared-123",
      },
      uploadHostedReel: {
        success: true,
      },
    });

    phase = "publish";
    await db
      .update(publications)
      .set({
        scheduledFor: dueScheduledFor,
        updatedAt: new Date(),
      })
      .where(eq(publications.id, publicationId));

    const publishSummary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-publish-worker`,
      concurrency: 1,
    });

    const publishedPublicationRows = await db
      .select({
        status: publications.status,
        externalPostId: publications.externalPostId,
        publishedAt: publications.publishedAt,
      })
      .from(publications)
      .where(eq(publications.id, publicationId))
      .limit(1);

    assert.equal(publishSummary.claimed, 1);
    assert.equal(publishSummary.published, 1);
    assert.equal(publishedPublicationRows[0]?.status, "published");
    assert.equal(publishedPublicationRows[0]?.externalPostId, "fb-video-prepared-123");
    assert.ok(publishedPublicationRows[0]?.publishedAt);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalMetaAppUrl === undefined) {
      delete process.env.META_APP_URL;
    } else {
      process.env.META_APP_URL = originalMetaAppUrl;
    }

    if (originalMetaAppSecret === undefined) {
      delete process.env.META_APP_SECRET;
    } else {
      process.env.META_APP_SECRET = originalMetaAppSecret;
    }

    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(eq(contentItems.id, contentItemId));
  }
});

test("skips due publications on an account that already has a future retry scheduled", async () => {
  const db = getDb();
  const prefix = `test-account-cooldown-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 2 * 60 * 1000);
  const futureRetryAt = new Date(Date.now() + 20 * 60 * 1000);
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = async () => {
    fetchCalls += 1;

    return new Response(JSON.stringify({ id: `${prefix}-facebook-post` }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    });
  };

  const contentRows = await db
    .insert(contentItems)
    .values([
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} cooldown content body`,
        stage: "ready",
      },
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} blocked content body`,
        stage: "ready",
      },
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} other account body`,
        stage: "ready",
      },
    ])
    .returning({ id: contentItems.id });
  const contentItemIds = contentRows.map((row) => row.id);

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values([
        {
          contentItemId: contentItemIds[0],
          platform: "facebook",
          title: null,
          body: `${prefix} cooldown body`,
          status: "ready",
          validationIssues: [],
        },
        {
          contentItemId: contentItemIds[1],
          platform: "facebook",
          title: null,
          body: `${prefix} blocked body`,
          status: "ready",
          validationIssues: [],
        },
        {
          contentItemId: contentItemIds[2],
          platform: "facebook",
          title: null,
          body: `${prefix} other account body`,
          status: "ready",
          validationIssues: [],
        },
      ])
      .returning({ id: variants.id });

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values([
        {
          workspaceId: 1,
          providerAuthorizationId: authorizationId,
          platform: "facebook",
          accountType: "facebook_page",
          platformAccountId: `${prefix}-cooldown-account`,
          userLabel: `${prefix}-cooldown-label`,
          status: "active",
          metadata: {
            pageAccessToken: "test-page-token-a",
          },
        },
        {
          workspaceId: 1,
          providerAuthorizationId: authorizationId,
          platform: "facebook",
          accountType: "facebook_page",
          platformAccountId: `${prefix}-ready-account`,
          userLabel: `${prefix}-ready-label`,
          status: "active",
          metadata: {
            pageAccessToken: "test-page-token-b",
          },
        },
      ])
      .returning({ id: connectedAccounts.id });
    const cooledDownAccountId = connectedAccountRows[0].id;
    const readyAccountId = connectedAccountRows[1].id;

    const publicationRows = await db
      .insert(publications)
      .values([
        {
          variantId: variantRows[0].id,
          connectedAccountId: cooledDownAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} cooldown body`,
          scheduledFor,
          nextRetryAt: futureRetryAt,
          retryCount: 1,
          status: "scheduled",
        },
        {
          variantId: variantRows[1].id,
          connectedAccountId: cooledDownAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} blocked body`,
          scheduledFor,
          status: "scheduled",
        },
        {
          variantId: variantRows[2].id,
          connectedAccountId: readyAccountId,
          titleSnapshot: null,
          bodySnapshot: `${prefix} other account body`,
          scheduledFor,
          status: "scheduled",
        },
      ])
      .returning({ id: publications.id });
    const cooldownPublicationId = publicationRows[0].id;
    const blockedPublicationId = publicationRows[1].id;
    const readyPublicationId = publicationRows[2].id;

    const summary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-worker`,
      concurrency: 3,
    });

    const publicationStateRows = await db
      .select({
        id: publications.id,
        status: publications.status,
        externalPostId: publications.externalPostId,
        nextRetryAt: publications.nextRetryAt,
        processingStartedAt: publications.processingStartedAt,
      })
      .from(publications)
      .where(inArray(publications.id, publicationRows.map((row) => row.id)));

    assert.equal(summary.claimed, 1);
    assert.equal(summary.results.length, 1);
    assert.equal(summary.results[0]?.publicationId, readyPublicationId);
    assert.equal(fetchCalls, 1);

    const cooldownRow = publicationStateRows.find((row) => row.id === cooldownPublicationId);
    const blockedRow = publicationStateRows.find((row) => row.id === blockedPublicationId);
    const readyRow = publicationStateRows.find((row) => row.id === readyPublicationId);

    assert.ok(cooldownRow);
    assert.equal(cooldownRow.status, "scheduled");
    assert.deepEqual(cooldownRow.nextRetryAt, futureRetryAt);
    assert.equal(cooldownRow.processingStartedAt, null);

    assert.ok(blockedRow);
    assert.equal(blockedRow.status, "scheduled");
    assert.equal(blockedRow.externalPostId, null);
    assert.equal(blockedRow.processingStartedAt, null);

    assert.ok(readyRow);
    assert.equal(readyRow.status, "published");
    assert.ok(readyRow.externalPostId);
  } finally {
    globalThis.fetch = originalFetch;
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(inArray(contentItems.id, contentItemIds));
  }
});

test("uses a longer retry window for rate-limited publishes than for generic retryable failures", async () => {
  const db = getDb();
  const prefix = `test-rate-limit-backoff-${Date.now()}`;
  const scheduledFor = new Date(Date.now() - 2 * 60 * 1000);
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = async (input) => {
    fetchCalls += 1;

    const url = input instanceof Request ? input.url : String(input);

    if (url.includes(`${prefix}-rate-limited-account`)) {
      return new Response(
        JSON.stringify({
          error: {
            message: "Too many requests",
            code: 4,
          },
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
          },
        },
      );
    }

    return new Response(
      JSON.stringify({
        error: {
          message: "Temporary outage",
          code: 2,
        },
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  };

  const contentRows = await db
    .insert(contentItems)
    .values([
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} rate-limited body`,
        stage: "ready",
      },
      {
        workspaceId: 1,
        title: null,
        body: `${prefix} generic retry body`,
        stage: "ready",
      },
    ])
    .returning({ id: contentItems.id });
  const contentItemIds = contentRows.map((row) => row.id);

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values({
      workspaceId: 1,
      provider: "meta",
      providerUserId: `${prefix}-provider-user`,
      providerUserName: `${prefix} auth`,
      accessToken: "test-access-token",
      status: "active",
      scopes: [],
    })
    .returning({ id: providerAuthorizations.id });
  const authorizationId = authorizationRows[0].id;

  try {
    const variantRows = await db
      .insert(variants)
      .values([
        {
          contentItemId: contentItemIds[0],
          platform: "facebook",
          title: null,
          body: `${prefix} rate-limited body`,
          status: "ready",
          validationIssues: [],
        },
        {
          contentItemId: contentItemIds[1],
          platform: "facebook",
          title: null,
          body: `${prefix} generic retry body`,
          status: "ready",
          validationIssues: [],
        },
      ])
      .returning({ id: variants.id });

    const connectedAccountRows = await db
      .insert(connectedAccounts)
      .values([
        {
          workspaceId: 1,
          providerAuthorizationId: authorizationId,
          platform: "facebook",
          accountType: "facebook_page",
          platformAccountId: `${prefix}-rate-limited-account`,
          userLabel: `${prefix}-rate-limited-label`,
          status: "active",
          metadata: {
            pageAccessToken: "test-page-token-a",
          },
        },
        {
          workspaceId: 1,
          providerAuthorizationId: authorizationId,
          platform: "facebook",
          accountType: "facebook_page",
          platformAccountId: `${prefix}-generic-account`,
          userLabel: `${prefix}-generic-label`,
          status: "active",
          metadata: {
            pageAccessToken: "test-page-token-b",
          },
        },
      ])
      .returning({ id: connectedAccounts.id });

    const publicationRows = await db
      .insert(publications)
      .values([
        {
          variantId: variantRows[0].id,
          connectedAccountId: connectedAccountRows[0].id,
          titleSnapshot: null,
          bodySnapshot: `${prefix} rate-limited body`,
          scheduledFor,
          status: "scheduled",
        },
        {
          variantId: variantRows[1].id,
          connectedAccountId: connectedAccountRows[1].id,
          titleSnapshot: null,
          bodySnapshot: `${prefix} generic retry body`,
          scheduledFor,
          status: "scheduled",
        },
      ])
      .returning({ id: publications.id });

    const summary = await processDuePublications({
      limit: 10,
      workerId: `${prefix}-worker`,
      concurrency: 2,
    });

    const publicationStateRows = await db
      .select({
        id: publications.id,
        status: publications.status,
        nextRetryAt: publications.nextRetryAt,
        lastAttemptedAt: publications.lastAttemptedAt,
        lastErrorCode: publications.lastErrorCode,
      })
      .from(publications)
      .where(inArray(publications.id, publicationRows.map((row) => row.id)));

    assert.equal(summary.claimed, 2);
    assert.equal(summary.retryScheduled, 2);
    assert.equal(fetchCalls, 2);

    const rateLimitedRow = publicationStateRows.find((row) => row.id === publicationRows[0].id);
    const genericRetryRow = publicationStateRows.find((row) => row.id === publicationRows[1].id);

    assert.ok(rateLimitedRow);
    assert.equal(rateLimitedRow.status, "scheduled");
    assert.equal(rateLimitedRow.lastErrorCode, "facebook_rate_limited");
    assert.ok(rateLimitedRow.lastAttemptedAt);
    assert.ok(rateLimitedRow.nextRetryAt);

    assert.ok(genericRetryRow);
    assert.equal(genericRetryRow.status, "scheduled");
    assert.equal(genericRetryRow.lastErrorCode, "facebook_publish_retryable");
    assert.ok(genericRetryRow.lastAttemptedAt);
    assert.ok(genericRetryRow.nextRetryAt);

    const rateLimitedDelayMs =
      rateLimitedRow.nextRetryAt.getTime() - rateLimitedRow.lastAttemptedAt.getTime();
    const genericRetryDelayMs =
      genericRetryRow.nextRetryAt.getTime() - genericRetryRow.lastAttemptedAt.getTime();

    assert.equal(rateLimitedDelayMs, 15 * 60 * 1000);
    assert.equal(genericRetryDelayMs, 5 * 60 * 1000);
  } finally {
    globalThis.fetch = originalFetch;
    await db
      .delete(providerAuthorizations)
      .where(eq(providerAuthorizations.id, authorizationId));
    await db
      .delete(contentItems)
      .where(inArray(contentItems.id, contentItemIds));
  }
});
