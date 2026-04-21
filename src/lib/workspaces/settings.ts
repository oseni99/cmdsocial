export function normalizeWorkspaceName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export function isValidWorkspaceName(name: string) {
  const normalized = normalizeWorkspaceName(name);
  return normalized.length >= 3 && normalized.length <= 255;
}

export function canManageWorkspaceConnections(role: "owner" | "member") {
  return role === "owner";
}

export function isStarterWorkspaceName(name: string) {
  return normalizeWorkspaceName(name).toLowerCase() === "default-cmd";
}
