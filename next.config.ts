import type { NextConfig } from "next";

export const SERVER_ACTION_BODY_SIZE_LIMIT = "64mb";

export function getAllowedDevOriginsFromUrls(configuredUrls: Array<string | undefined>) {
  const allowedOrigins = new Set<string>();

  for (const configuredUrl of configuredUrls) {
    if (!configuredUrl) {
      continue;
    }

    try {
      const url = new URL(configuredUrl.trim());
      allowedOrigins.add(url.hostname);
    } catch {
      // Ignore malformed env values here; the provider-specific setup pages
      // surface the real callback URL directly for easier debugging.
    }
  }

  // Treat localhost and 127.0.0.1 as equivalent in dev so OAuth and HMR keep
  // working even if a provider callback or browser tab uses the other loopback host.
  if (allowedOrigins.has("localhost") || allowedOrigins.has("127.0.0.1")) {
    allowedOrigins.add("localhost");
    allowedOrigins.add("127.0.0.1");
  }

  return Array.from(allowedOrigins);
}

function getAllowedDevOrigins() {
  return getAllowedDevOriginsFromUrls([process.env.APP_URL, process.env.META_APP_URL]);
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: getAllowedDevOrigins(),
  experimental: {
    serverActions: {
      bodySizeLimit: SERVER_ACTION_BODY_SIZE_LIMIT,
    },
  },
  typescript: {
    tsconfigPath: "./tsconfig.next.json",
  },
};

export default nextConfig;
