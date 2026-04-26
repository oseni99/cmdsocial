const EMAIL_MAX_LENGTH = 255;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string) {
  const normalized = normalizeEmail(email);

  return (
    normalized.length > 0 &&
    normalized.length <= EMAIL_MAX_LENGTH &&
    normalized.includes("@") &&
    normalized.includes(".")
  );
}

export function buildDefaultWorkspaceName(params: {
  displayName: string | null | undefined;
  email: string;
}) {
  void params;
  return "default-cmd";
}
