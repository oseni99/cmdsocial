const LOCAL_APP_HOSTS = new Set(["127.0.0.1", "localhost"]);

function getUrlPort(url: URL) {
  if (url.port) {
    return url.port;
  }

  if (url.protocol === "https:") {
    return "443";
  }

  return "80";
}

export function getCanonicalAppRedirectUrl(requestUrl: string) {
  const configuredAppUrl = process.env.APP_URL?.trim();

  if (!configuredAppUrl) {
    return null;
  }

  const request = new URL(requestUrl);
  const app = new URL(configuredAppUrl);

  if (
    !LOCAL_APP_HOSTS.has(request.hostname) ||
    !LOCAL_APP_HOSTS.has(app.hostname)
  ) {
    return null;
  }

  if (getUrlPort(request) !== getUrlPort(app)) {
    return null;
  }

  if (request.hostname === app.hostname) {
    return null;
  }

  const redirectUrl = new URL(request.pathname + request.search, app);

  return redirectUrl.toString();
}
