import { redirect } from "next/navigation";

import { getPostAuthCompletionPath } from "@/lib/auth/post-auth";

export const dynamic = "force-dynamic";

type AuthCompletePageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getSingleParam(
  searchParams: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = searchParams[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

export default async function AuthCompletePage({ searchParams }: AuthCompletePageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const redirectTo = getSingleParam(resolvedSearchParams, "redirectTo");
  const handoff = getSingleParam(resolvedSearchParams, "handoff");
  const completionPath = getPostAuthCompletionPath(redirectTo);
  const completionUrl = new URL(
    completionPath,
    process.env.APP_URL?.trim() || "http://127.0.0.1:3000",
  );

  if (handoff) {
    completionUrl.searchParams.set("handoff", handoff);
  }

  redirect(`${completionUrl.pathname}${completionUrl.search}`);
}
