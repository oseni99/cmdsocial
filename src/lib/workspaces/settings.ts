export const WORKSPACE_NAME_MIN_LENGTH = 3;
export const WORKSPACE_NAME_MAX_LENGTH = 40;

export function normalizeWorkspaceName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export function isValidWorkspaceName(name: string) {
  const normalized = normalizeWorkspaceName(name);
  return (
    normalized.length >= WORKSPACE_NAME_MIN_LENGTH &&
    normalized.length <= WORKSPACE_NAME_MAX_LENGTH
  );
}

export function canManageWorkspaceConnections(role: "owner" | "member") {
  return role === "owner";
}

export function isStarterWorkspaceName(name: string) {
  return normalizeWorkspaceName(name).toLowerCase() === "default-cmd";
}
