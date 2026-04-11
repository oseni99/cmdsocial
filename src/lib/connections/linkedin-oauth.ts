import { randomBytes } from "node:crypto";

const DEFAULT_APP_URL = "http://127.0.0.1:3000";
const LINKEDIN_AUTHORIZE_ENDPOINT = "https://www.linkedin.com/oauth/v2/authorization";
const LINKEDIN_TOKEN_ENDPOINT = "https://www.linkedin.com/oauth/v2/accessToken";
const LINKEDIN_USERINFO_ENDPOINT = "https://api.linkedin.com/v2/userinfo";

export const LINKEDIN_OAUTH_SCOPES = [
  "openid",
  "profile",
  "email",
  "w_member_social",
] as const;
export const LINKEDIN_OAUTH_COOKIE_STATE = "cmdsocial_linkedin_oauth_state";

type LinkedInTokenResponse = {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  refresh_token?: string;
  error?: string;
  error_description?: string;
};

type LinkedInUserInfoResponse = {
  sub?: string;
  name?: string;
  email?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  locale?: string;
  email_verified?: boolean;
  error?: string;
  error_description?: string;
};

export type LinkedInAuthenticatedUser = {
  id: string;
  name: string | null;
  email: string | null;
};

export type LinkedInOAuthTokens = {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: Date | null;
  scope: string | null;
};

export class LinkedInOAuthError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "LinkedInOAuthError";
    this.code = code;
  }
}

function getLinkedInClientConfig() {
  return {
    clientId: process.env.LINKEDIN_CLIENT_ID?.trim() || null,
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET?.trim() || null,
  };
}

function getConfiguredAppUrl() {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return DEFAULT_APP_URL;
  }

  return configuredAppUrl.replace(/\/$/, "");
}

function buildLinkedInErrorMessage(
  fallback: string,
  payload?: LinkedInTokenResponse | LinkedInUserInfoResponse | null,
) {
  if (!payload) {
    return fallback;
  }

  if ("error_description" in payload && payload.error_description) {
    return payload.error_description;
  }

  if ("error" in payload && payload.error) {
    return payload.error;
  }

  return fallback;
}

export function getConfiguredLinkedInAppUrl() {
  return getConfiguredAppUrl();
}

export function getLinkedInCallbackUrl(requestUrl: string) {
  const callbackUrl = new URL("/api/auth/linkedin/callback", getConfiguredAppUrl());

  if (!process.env.APP_URL) {
    callbackUrl.host = new URL(requestUrl).host;
    callbackUrl.protocol = new URL(requestUrl).protocol;
  }

  return callbackUrl.toString();
}

export function getDisplayedLinkedInCallbackUrl() {
  return new URL("/api/auth/linkedin/callback", getConfiguredAppUrl()).toString();
}

export function getLinkedInConnectStartUrl() {
  return new URL("/api/auth/linkedin/start", getConfiguredAppUrl()).toString();
}

export function createLinkedInAuthorizationRequest(requestUrl: string) {
  const { clientId } = getLinkedInClientConfig();

  if (!clientId) {
    throw new LinkedInOAuthError(
      "LINKEDIN_CLIENT_ID is missing. Add it before starting the LinkedIn connect flow.",
      "linkedin_client_id_missing",
    );
  }

  const state = randomBytes(24).toString("base64url");
  const authorizeUrl = new URL(LINKEDIN_AUTHORIZE_ENDPOINT);

  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", getLinkedInCallbackUrl(requestUrl));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("scope", LINKEDIN_OAUTH_SCOPES.join(" "));

  return {
    authorizeUrl: authorizeUrl.toString(),
    state,
  };
}

export async function exchangeLinkedInAuthorizationCode(params: {
  code: string;
  requestUrl: string;
}) {
  const { clientId, clientSecret } = getLinkedInClientConfig();

  if (!clientId) {
    throw new LinkedInOAuthError(
      "LINKEDIN_CLIENT_ID is missing. Add it before completing the LinkedIn connect flow.",
      "linkedin_client_id_missing",
    );
  }

  if (!clientSecret) {
    throw new LinkedInOAuthError(
      "LINKEDIN_CLIENT_SECRET is missing. Add it before completing the LinkedIn connect flow.",
      "linkedin_client_secret_missing",
    );
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: getLinkedInCallbackUrl(params.requestUrl),
    client_id: clientId,
    client_secret: clientSecret,
  });

  let response: Response;

  try {
    response = await fetch(LINKEDIN_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  } catch {
    throw new LinkedInOAuthError(
      "The LinkedIn token endpoint could not be reached. Try again when the network is available.",
      "linkedin_token_endpoint_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInTokenResponse | null;

  if (!response.ok || !payload?.access_token) {
    if (response.status === 400 || response.status === 401) {
      throw new LinkedInOAuthError(
        buildLinkedInErrorMessage(
          "LinkedIn rejected the authorization code. Start the connection flow again.",
          payload,
        ),
        "linkedin_authorization_code_rejected",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new LinkedInOAuthError(
        buildLinkedInErrorMessage(
          "The LinkedIn token exchange is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "linkedin_token_exchange_retryable",
      );
    }

    throw new LinkedInOAuthError(
      buildLinkedInErrorMessage("LinkedIn token exchange failed unexpectedly.", payload),
      "linkedin_token_exchange_failed",
    );
  }

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? null,
    tokenExpiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000)
        : null,
    scope: payload.scope ?? LINKEDIN_OAUTH_SCOPES.join(" "),
  } satisfies LinkedInOAuthTokens;
}

export async function getAuthenticatedLinkedInUser(accessToken: string) {
  let response: Response;

  try {
    response = await fetch(LINKEDIN_USERINFO_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new LinkedInOAuthError(
      "The LinkedIn user info endpoint could not be reached. Try the connection again shortly.",
      "linkedin_userinfo_unreachable",
    );
  }

  const payload = (await response.json().catch(() => null)) as LinkedInUserInfoResponse | null;

  if (!response.ok || !payload?.sub) {
    if (response.status === 401) {
      throw new LinkedInOAuthError(
        buildLinkedInErrorMessage(
          "LinkedIn did not accept the access token returned by the connect flow.",
          payload,
        ),
        "linkedin_userinfo_unauthorized",
      );
    }

    if (response.status === 429 || response.status >= 500) {
      throw new LinkedInOAuthError(
        buildLinkedInErrorMessage(
          "LinkedIn user info is temporarily unavailable. Try the connection again shortly.",
          payload,
        ),
        "linkedin_userinfo_retryable",
      );
    }

    throw new LinkedInOAuthError(
      buildLinkedInErrorMessage(
        "LinkedIn did not return a usable member identity for this connection.",
        payload,
      ),
      "linkedin_userinfo_failed",
    );
  }

  return {
    id: payload.sub,
    name: payload.name?.trim() || null,
    email: payload.email?.trim() || null,
  } satisfies LinkedInAuthenticatedUser;
}
