import { and, eq } from "drizzle-orm";

import { hashPassword } from "../src/lib/auth/password";
import { normalizeEmail } from "../src/lib/auth/user-provisioning";
import { getDb } from "../src/lib/db/client";
import {
  connectedAccounts,
  contentItems,
  publications,
  providerAuthorizations,
  users,
  variants,
  workspaceMemberships,
  workspaces,
} from "../src/lib/db/schema";

async function seed() {
  const db = getDb();
  const seededEmail = normalizeEmail("demo@cmdsocial.app");
  const demoPassword = process.env.DEMO_USER_PASSWORD?.trim() || "demo12345";
  const demoPasswordHash = await hashPassword(demoPassword);
  const demoXAccessToken = process.env.DEMO_X_ACCESS_TOKEN?.trim() || null;
  const demoXRefreshToken = process.env.DEMO_X_REFRESH_TOKEN?.trim() || null;
  const demoXTokenExpiresAt = process.env.DEMO_X_TOKEN_EXPIRES_AT
    ? new Date(process.env.DEMO_X_TOKEN_EXPIRES_AT)
    : null;

  const existingUsers = await db
    .select({
      id: users.id,
    })
    .from(users)
    .where(eq(users.email, seededEmail))
    .limit(1);

  let userId = existingUsers[0]?.id;

  if (!userId) {
    const insertedUsers = await db
      .insert(users)
      .values({
        email: seededEmail,
        displayName: "Demo Creator",
        passwordHash: demoPasswordHash,
        timezone: "America/Chicago",
      })
      .returning({ id: users.id });

    userId = insertedUsers[0].id;
  }

  const existingWorkspaces = await db
    .select({
      id: workspaces.id,
    })
    .from(workspaces)
    .where(eq(workspaces.userId, userId))
    .limit(1);

  let workspaceId = existingWorkspaces[0]?.id;

  if (!workspaceId) {
    const insertedWorkspaces = await db
      .insert(workspaces)
      .values({
        userId,
        name: "Demo Creator Workspace",
        timezone: "America/Chicago",
        isDefault: true,
      })
      .returning({ id: workspaces.id });

    workspaceId = insertedWorkspaces[0].id;
  }

  await db
    .update(users)
    .set({
      activeWorkspaceId: workspaceId,
      passwordHash: demoPasswordHash,
    })
    .where(eq(users.id, userId));

  const existingMemberships = await db
    .select({
      id: workspaceMemberships.id,
    })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, workspaceId),
        eq(workspaceMemberships.userId, userId),
      ),
    )
    .limit(1);

  if (!existingMemberships[0]) {
    await db.insert(workspaceMemberships).values({
      workspaceId,
      userId,
      role: "owner",
    });
  }

  await db
    .update(users)
    .set({
      activeWorkspaceId: workspaceId,
    })
    .where(eq(users.id, userId));

  await db.delete(publications);
  await db.delete(connectedAccounts);
  await db.delete(providerAuthorizations);
  await db.delete(variants);
  await db.delete(contentItems).where(eq(contentItems.workspaceId, workspaceId));

  await db
    .insert(contentItems)
    .values([
      {
        workspaceId,
        title: "Founder story thread",
        body: "Share the real story of how the product scope changed after talking to five users.",
        stage: "idea",
        tags: ["founder journey", "customer research"],
      },
      {
        workspaceId,
        title: "Three product lessons",
        body: "Write about the tradeoffs we made while shipping the MVP and what I would do differently now.",
        stage: "idea",
        tags: ["product", "building in public"],
      },
      {
        workspaceId,
        title: "What consistency really feels like",
        body: "Describe the unglamorous routine behind posting every week and how the system helps remove friction.",
        stage: "idea",
        tags: ["content systems", "creator workflow"],
      },
    ]);

  const draftRows = await db
    .insert(contentItems)
    .values([
      {
        workspaceId,
        title: "What five customer calls did to our roadmap",
        body: "Five conversations changed the order of our roadmap. The biggest lesson was that users were not asking for more features. They were asking for more confidence.",
        stage: "draft",
      },
      {
        workspaceId,
        title: "Three lessons from shipping our MVP",
        body: "Lesson one: speed matters, but only if feedback loops stay honest. Lesson two: every shortcut becomes visible in onboarding. Lesson three: the product story gets clearer when you write about what changed.",
        stage: "ready",
      },
      {
        workspaceId,
        title: "Why solo operators need a content operating system",
        body: "The hardest part is rarely writing one post. The hard part is turning one idea into a repeatable workflow without making the system feel heavy.",
        stage: "draft",
      },
    ])
    .returning({
      id: contentItems.id,
      title: contentItems.title,
    });

  const authorizationRows = await db
    .insert(providerAuthorizations)
    .values([
      {
        workspaceId,
        provider: "linkedin",
        providerUserId: "linkedin-demo-user-1",
        providerUserName: "Demo LinkedIn User",
        status: "active",
      },
      {
        workspaceId,
        provider: "x",
        providerUserId: "x-demo-user-1",
        providerUserName: "Demo X User",
        status: demoXAccessToken ? "active" : "expired",
        accessToken: demoXAccessToken,
        refreshToken: demoXRefreshToken,
        tokenExpiresAt:
          demoXTokenExpiresAt instanceof Date && !Number.isNaN(demoXTokenExpiresAt.getTime())
            ? demoXTokenExpiresAt
            : null,
        scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
      },
    ])
    .returning({
      id: providerAuthorizations.id,
      provider: providerAuthorizations.provider,
    });

  const accountRows = await db
    .insert(connectedAccounts)
    .values([
      {
        workspaceId,
        providerAuthorizationId: authorizationRows.find((row) => row.provider === "linkedin")!.id,
        platform: "linkedin",
        accountType: "linkedin_member",
        platformAccountId: "linkedin-demo-1",
        platformDisplayName: "Demo LinkedIn",
        userLabel: "demo_linkedin_account",
        status: "active",
        metadata: {},
      },
      {
        workspaceId,
        providerAuthorizationId: authorizationRows.find((row) => row.provider === "x")!.id,
        platform: "x",
        accountType: "x_account",
        platformAccountId: "x-demo-1",
        platformHandle: "@demo_x",
        platformDisplayName: "Demo X",
        userLabel: "demo_x_account",
        status: demoXAccessToken ? "active" : "reconnect_needed",
        metadata: {
          seedPlaceholder: true,
        },
      },
    ])
    .returning({
      id: connectedAccounts.id,
      platform: connectedAccounts.platform,
    });

  const variantRows = await db
    .insert(variants)
    .values([
      {
        contentItemId: draftRows[0].id,
        platform: "linkedin",
        title: "What five customer calls did to our roadmap",
        body: "Customer calls did not just refine the roadmap. They changed the narrative of what mattered next.",
        status: "draft",
      },
      {
        contentItemId: draftRows[1].id,
        platform: "linkedin",
        title: "Three lessons from shipping our MVP",
        body: "Shipping our MVP taught us that honest feedback beats perfect planning.",
        status: "ready",
      },
      {
        contentItemId: draftRows[1].id,
        platform: "x",
        title: "Three lessons from shipping our MVP",
        body: "3 lessons from shipping our MVP: feedback beats assumptions, onboarding reveals every shortcut, writing clarifies the story.",
        status: "ready",
      },
    ])
    .returning({
      id: variants.id,
      platform: variants.platform,
      title: variants.title,
      body: variants.body,
    });

  const linkedInConnection = accountRows.find((row) => row.platform === "linkedin");
  const xConnection = accountRows.find((row) => row.platform === "x");
  const linkedInVariant = variantRows.find((row) => row.platform === "linkedin" && row.id !== variantRows[0].id);
  const xVariant = variantRows.find((row) => row.platform === "x");

  if (linkedInConnection && linkedInVariant && xConnection && xVariant) {
    const now = Date.now();

    await db.insert(publications).values([
      {
        variantId: xVariant.id,
        connectedAccountId: xConnection.id,
        titleSnapshot: xVariant.title,
        bodySnapshot: xVariant.body,
        scheduledFor: new Date(now - 1000 * 60 * 10),
        scheduledTimezone: "America/Chicago",
        status: "scheduled",
      },
      {
        variantId: linkedInVariant.id,
        connectedAccountId: linkedInConnection.id,
        titleSnapshot: linkedInVariant.title,
        bodySnapshot: linkedInVariant.body,
        scheduledFor: new Date(now + 1000 * 60 * 60 * 6),
        scheduledTimezone: "America/Chicago",
        status: "scheduled",
      },
    ]);
  }

  console.log("Seeded demo workspace successfully.");
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    process.exit();
  });
