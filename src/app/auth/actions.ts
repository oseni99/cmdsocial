"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";

import { registerWorkspaceOwnerUser } from "@/lib/auth/accounts";
import { createAuthMagicLink } from "@/lib/auth/magic-link";
import { getPostAuthCompletionPath } from "@/lib/auth/post-auth";
import { createUserSession, invalidateCurrentSession } from "@/lib/auth/session";
import { hashPassword, isValidPassword, verifyPassword } from "@/lib/auth/password";
import {
  isValidEmail,
  normalizeEmail,
} from "@/lib/auth/user-provisioning";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { sendAuthMagicLinkEmail } from "@/lib/email/mailer";
import {
  isValidOptionalDisplayName,
  parseAuthFormSource,
} from "@/lib/forms/server-action-validation";

function encodeFeedbackPath(path: "/login" | "/signup", params: {
  feedback: "error" | "success";
  message: string;
}) {
  const searchParams = new URLSearchParams({
    feedback: params.feedback,
    message: params.message,
  });

  return `${path}?${searchParams.toString()}`;
}

function getTrimmedFormValue(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

function getPostAuthRedirectTarget(formData: FormData) {
  const redirectTo = getTrimmedFormValue(formData, "redirectTo");

  if (redirectTo.startsWith("/") && !redirectTo.startsWith("//")) {
    return redirectTo;
  }

  return "/content";
}

export async function signup(formData: FormData) {
  const db = getDb();
  const redirectTo = getPostAuthRedirectTarget(formData);
  const displayName = getTrimmedFormValue(formData, "displayName") || null;
  const email = normalizeEmail(getTrimmedFormValue(formData, "email"));
  const password = getTrimmedFormValue(formData, "password");

  if (!isValidEmail(email)) {
    redirect(encodeFeedbackPath("/signup", {
      feedback: "error",
      message: "Enter a valid email address.",
    }));
  }

  if (!isValidOptionalDisplayName(displayName ?? "")) {
    redirect(encodeFeedbackPath("/signup", {
      feedback: "error",
      message: "Display names must stay within 255 characters.",
    }));
  }

  if (!isValidPassword(password)) {
    redirect(encodeFeedbackPath("/signup", {
      feedback: "error",
      message: "Use a password with at least 8 characters.",
    }));
  }

  const existingUser = await db
    .select({
      id: users.id,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existingUser[0]) {
    redirect(encodeFeedbackPath("/login", {
      feedback: "error",
      message: "That email already has an account. Log in instead.",
    }));
  }

  const passwordHash = await hashPassword(password);

  let userId: number | null = null;

  try {
    const createdUser = await registerWorkspaceOwnerUser({
      email,
      displayName,
      passwordHash,
    });
    userId = createdUser.userId;
  } catch {
    redirect(encodeFeedbackPath("/signup", {
      feedback: "error",
      message: "We could not create your account. Try again.",
    }));
  }

  await createUserSession(userId);
  redirect(getPostAuthCompletionPath(redirectTo));
}

export async function login(formData: FormData) {
  const db = getDb();
  const redirectTo = getPostAuthRedirectTarget(formData);
  const email = normalizeEmail(getTrimmedFormValue(formData, "email"));
  const password = getTrimmedFormValue(formData, "password");

  if (!isValidEmail(email) || !password) {
    redirect(encodeFeedbackPath("/login", {
      feedback: "error",
      message: "Enter your email and password to continue.",
    }));
  }

  const matchedUsers = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const matchedUser = matchedUsers[0];
  const isPasswordValid = await verifyPassword(password, matchedUser?.passwordHash);

  if (!matchedUser || !isPasswordValid) {
    redirect(encodeFeedbackPath("/login", {
      feedback: "error",
      message: "That email and password combination did not match.",
    }));
  }

  await createUserSession(matchedUser.id);
  redirect(getPostAuthCompletionPath(redirectTo));
}

export async function requestMagicLink(formData: FormData) {
  const redirectTo = getPostAuthRedirectTarget(formData);
  const email = normalizeEmail(getTrimmedFormValue(formData, "email"));
  const source = parseAuthFormSource(getTrimmedFormValue(formData, "source"));
  const feedbackPath = source === "signup" ? "/signup" : "/login";

  if (!isValidEmail(email)) {
    redirect(encodeFeedbackPath(feedbackPath, {
      feedback: "error",
      message: "Enter a valid email address to receive a sign-in link.",
    }));
  }

  const magicLink = await createAuthMagicLink({
    email,
    redirectTo,
  });

  const delivery = await sendAuthMagicLinkEmail({
    email,
    signInPath: magicLink.path,
    expiresAt: magicLink.expiresAt,
  });

  redirect(encodeFeedbackPath(feedbackPath, {
    feedback: "success",
    message:
      delivery.mode === "smtp"
        ? `Check ${email} for your sign-in link.`
        : `Magic link ready for ${email}. In local dev, check the server logs for the sign-in link.`,
  }));
}

export async function logout() {
  await invalidateCurrentSession();
  redirect("/login");
}
