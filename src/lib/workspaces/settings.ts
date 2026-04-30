export type WorkspaceRole = "owner" | "member" | "viewer";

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

export function canManageWorkspaceConnections(role: WorkspaceRole) {
  return role === "owner";
}

export function canManageWorkspace(role: WorkspaceRole) {
  return role === "owner";
}

export function canWriteWorkspace(role: WorkspaceRole) {
  return role !== "viewer";
}

export function getWorkspaceRoleLabel(role: WorkspaceRole) {
  if (role === "owner") {
    return "Admin";
  }

  if (role === "viewer") {
    return "Viewer";
  }

  return "Member";
}

export function getWorkspaceRoleDescription(role: WorkspaceRole) {
  if (role === "owner") {
    return "Manage workspace, teammates, connections, content, and publishing.";
  }

  if (role === "viewer") {
    return "Read-only access across the workspace.";
  }

  return "Create and edit content, plus schedule and publish, without managing teammates or connections.";
}

export function isStarterWorkspaceName(name: string) {
  return normalizeWorkspaceName(name).toLowerCase() === "default-cmd";
}
