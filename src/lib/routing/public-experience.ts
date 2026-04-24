const PUBLIC_EXPERIENCE_PATHS = new Set(["/", "/login", "/signup"]);
const PUBLIC_EXPERIENCE_PREFIXES = ["/invite/", "/auth/"];

export function isPublicExperiencePath(pathname: string | null | undefined) {
  if (!pathname) {
    return false;
  }

  if (PUBLIC_EXPERIENCE_PATHS.has(pathname)) {
    return true;
  }

  return PUBLIC_EXPERIENCE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
