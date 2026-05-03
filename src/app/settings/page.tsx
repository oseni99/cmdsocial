import type { CSSProperties } from "react";

import { PendingInviteActions } from "./copy-invite-button";
import {
  clearWorkspaceLogo,
  createWorkspaceInvitation,
  deleteWorkspace,
  leaveWorkspace,
  removeWorkspaceMember,
  renameWorkspace,
  revokeWorkspaceInvitation,
  transferWorkspaceOwnership,
  updateWorkspaceLogo,
  updateWorkspaceMemberRole,
  updateWorkspaceReviewPolicy,
} from "../workspace/actions";
import { getWorkspaceMembersState } from "@/lib/workspaces/members";
import { getWorkspaceInvitationsState } from "@/lib/workspaces/invitations";
import { formatNotificationRelativeTime } from "@/lib/notifications";
import {
  getWorkspaceAccentLabel,
  getWorkspaceAccentTheme,
  getWorkspaceInitials,
  getWorkspaceRoleDescription,
  getWorkspaceRoleLabel,
  isStarterWorkspaceName,
  WORKSPACE_ACCENT_TOKENS,
  WORKSPACE_NAME_MAX_LENGTH,
} from "@/lib/workspaces/settings";

export const dynamic = "force-dynamic";

type SettingsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function formatDate(date: Date | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getInvitationStatusTone(status: "pending" | "accepted" | "revoked" | "expired") {
  switch (status) {
    case "accepted":
      return "ready";
    case "expired":
      return "expired";
    case "revoked":
      return "revoked";
    case "pending":
    default:
      return "draft";
  }
}

function getInvitationStatusDescription(status: "pending" | "accepted" | "revoked" | "expired") {
  switch (status) {
    case "accepted":
      return "Teammate joined this workspace.";
    case "revoked":
      return "Invite access was removed before it could be used.";
    case "expired":
      return "Invite expired before it was accepted.";
    case "pending":
    default:
      return "Waiting for the teammate to accept the invite.";
  }
}

function getInvitationSenderLabel(displayName: string | null | undefined, email: string | undefined) {
  return displayName?.trim() || email || "Unknown sender";
}

function getInvitationStatusSummary(params: {
  status: "pending" | "accepted" | "revoked" | "expired";
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}) {
  const details = [`Created ${formatDate(params.createdAt)}`];

  if (params.status === "accepted" && params.acceptedAt) {
    details.push(`Accepted ${formatDate(params.acceptedAt)}`);
  } else if (params.status === "revoked" && params.revokedAt) {
    details.push(`Revoked ${formatDate(params.revokedAt)}`);
  } else if (params.status === "expired") {
    details.push(`Expired ${formatDate(params.expiresAt)}`);
  } else {
    details.push(`Expires ${formatDate(params.expiresAt)}`);
  }

  return details.join(" · ");
}

function getInvitationHistorySummary(params: {
  invitedByDisplayName: string | null | undefined;
  invitedByEmail: string | undefined;
  createdAt: Date;
  now: Date;
}) {
  return `Sent by ${getInvitationSenderLabel(
    params.invitedByDisplayName,
    params.invitedByEmail,
  )} ${formatNotificationRelativeTime(params.now, params.createdAt)}.`;
}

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

function getWorkspaceIdentityStyle(accentToken: (typeof WORKSPACE_ACCENT_TOKENS)[number]) {
  const theme = getWorkspaceAccentTheme(accentToken);

  return {
    "--workspace-accent-badge-background": theme.badgeBackground,
    "--workspace-accent-badge-border": theme.badgeBorder,
    "--workspace-accent-badge-foreground": theme.badgeForeground,
    "--workspace-accent-surface-background": theme.surfaceBackground,
    "--workspace-accent-surface-border": theme.surfaceBorder,
  } as CSSProperties;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const state = await getWorkspaceMembersState();
  const invitations = await getWorkspaceInvitationsState();
  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const inviteLink = getSingleParam(resolvedSearchParams, "inviteLink");
  const isOwner = state.workspace.role === "owner";
  const isReadOnlySettings = !isOwner;
  const isStarterName = isStarterWorkspaceName(state.workspace.name);
  const now = new Date();
  const pendingInvitations = invitations.filter((invitation) => invitation.status === "pending");
  const pastInvitations = invitations.filter((invitation) => invitation.status !== "pending");
  const ownershipCandidates = state.members.filter(
    (member) => member.userId !== state.workspace.currentUserId,
  );
  const workspaceInitials = getWorkspaceInitials(state.workspace.name);

  return (
    <main>
      <div className="shell workspace-page settings-page">
        <header className="settings-page__header">
          <div>
            <h1 className="settings-page__title">Settings</h1>
            <p className="settings-page__subtitle">
              {isOwner
                ? "Manage your workspace and team access."
                : "Review workspace identity, teammate access, and invite history."}
            </p>
          </div>
        </header>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Something needs attention" : "Settings updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        {isReadOnlySettings ? (
          <section className="panel feedback-banner">
            <p className="feedback-banner__title">Admin access</p>
            <p className="feedback-banner__copy">
              You can review workspace identity, members, and invite history here, but only workspace admins can update settings, manage teammates, or change connected-account access.
            </p>
          </section>
        ) : null}

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Workspace Identity</h2>
              <p className="settings-card__description">
                Set the visible workspace name and accent so switching stays immediate and safe.
              </p>
            </div>
          </div>
          {isOwner ? (
            <>
              <form action={renameWorkspace} className="settings-identity-form">
              <div
                className="settings-workspace-preview"
                style={getWorkspaceIdentityStyle(state.workspace.accentToken)}
              >
                {state.workspace.logoMediaAssetId ? (
                  <img
                    alt=""
                    aria-hidden="true"
                    className="settings-workspace-preview__logo"
                    src={`/api/media/${state.workspace.logoMediaAssetId}`}
                  />
                ) : (
                  <span aria-hidden="true" className="settings-workspace-preview__badge">
                    {workspaceInitials}
                  </span>
                )}
                <div className="settings-workspace-preview__copy">
                  <p className="settings-workspace-preview__name">{state.workspace.name}</p>
                  <p className="settings-workspace-preview__meta">
                    {getWorkspaceAccentLabel(state.workspace.accentToken)} accent
                  </p>
                </div>
              </div>

              <div className="settings-inline-form">
                <label className="field settings-inline-form__field">
                  <span className="field__label">Name</span>
                  <input
                    className="field__input"
                    defaultValue={state.workspace.name}
                    maxLength={WORKSPACE_NAME_MAX_LENGTH}
                    name="name"
                    placeholder="Acme Studio"
                    required
                    type="text"
                  />
                </label>
                <button className="button settings-inline-form__button" type="submit">
                  Save identity
                </button>
              </div>

              <div className="settings-accent-field">
                <span className="field__label">Accent</span>
                <div className="settings-accent-grid">
                  {WORKSPACE_ACCENT_TOKENS.map((accentToken) => {
                    const accentTheme = getWorkspaceAccentTheme(accentToken);

                    return (
                      <label
                        className="settings-accent-option"
                        key={accentToken}
                        style={getWorkspaceIdentityStyle(accentToken)}
                      >
                        <input
                          className="settings-accent-option__input"
                          defaultChecked={state.workspace.accentToken === accentToken}
                          name="accentToken"
                          type="radio"
                          value={accentToken}
                        />
                        <span aria-hidden="true" className="settings-accent-option__swatch">
                          <span
                            className="settings-accent-option__dot"
                            style={{ background: accentTheme.badgeForeground }}
                          />
                        </span>
                        <span className="settings-accent-option__label">
                          {accentTheme.label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
              </form>

              <form action={updateWorkspaceLogo} className="settings-logo-form">
                <label className="field settings-logo-form__field">
                  <span className="field__label">Workspace logo</span>
                  <input
                    accept="image/*"
                    className="field__input"
                    name="logo"
                    required
                    type="file"
                  />
                </label>
                <div className="settings-logo-form__actions">
                  <button className="button--ghost" type="submit">
                    Upload logo
                  </button>
                </div>
                <p className="table__copy">
                  Use PNG, JPG, or WebP up to 5 MB. We automatically normalize uploads into a square logo, and when no logo is set the workspace falls back to accent-backed initials.
                </p>
              </form>

              {state.workspace.logoMediaAssetId ? (
                <form action={clearWorkspaceLogo} className="settings-logo-remove-form">
                  <button className="button--ghost" type="submit">
                    Remove logo
                  </button>
                </form>
              ) : null}
            </>
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">
                {isStarterName
                  ? "Only workspace admins can replace the starter workspace name and adjust identity."
                  : "Only workspace admins can update this workspace identity."}
              </p>
            </div>
          )}
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Review Workflow</h2>
              <p className="settings-card__description">
                Decide whether channel versions need admin approval before they can be scheduled.
              </p>
            </div>
          </div>
          {isOwner ? (
            <form action={updateWorkspaceReviewPolicy} className="settings-note-row">
              <label className="field" style={{ maxWidth: "28rem", width: "100%" }}>
                <span className="field__label">Approval policy</span>
                <select
                  className="field__input"
                  defaultValue={state.workspace.requireReviewApproval ? "required" : "optional"}
                  name="reviewPolicy"
                >
                  <option value="optional">Approval optional</option>
                  <option value="required">Require approval before scheduling</option>
                </select>
              </label>
              <p className="table__copy">
                Optional workspaces can schedule ready channel versions without approval. Required workspaces keep review as a firm checkpoint before anything gets queued.
              </p>
              <div>
                <button className="button" type="submit">
                  Save workflow
                </button>
              </div>
            </form>
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">
                {state.workspace.requireReviewApproval
                  ? "This workspace requires admin approval before channel versions can be scheduled."
                  : "This workspace keeps approval optional, so ready channel versions can be scheduled without admin signoff."}
              </p>
            </div>
          )}
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Team Members</h2>
              <p className="settings-card__description">Invite teammates and manage access.</p>
            </div>
          </div>

          {isOwner ? (
            <>
              <form action={createWorkspaceInvitation} className="settings-team-invite-row">
                <label className="field settings-team-invite-row__email">
                  <span className="field__label">Email</span>
                  <input className="field__input" name="email" required type="email" />
                </label>
                <label className="field settings-team-invite-row__role">
                  <span className="field__label">Role</span>
                  <select className="field__input" defaultValue="member" name="role">
                    <option value="owner">Admin</option>
                    <option value="member">Member</option>
                    <option value="viewer">Viewer</option>
                  </select>
                </label>
                <button className="button settings-team-invite-row__button" type="submit">
                  Invite
                </button>
              </form>
              <div className="settings-note-row">
                <p className="table__copy">
                  Admins manage the workspace. Members can create, edit, schedule, and publish. Viewers can review only.
                </p>
              </div>
            </>
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">Only workspace admins can invite teammates.</p>
            </div>
          )}

          {inviteLink ? (
            <div className="settings-note-row">
              <p className="table__copy settings-note-row__copy">
                Invite link: <code className="settings-inline-code">{inviteLink}</code>
              </p>
            </div>
          ) : null}

          <div className="settings-list">
            <div className="settings-list__header">
              <h3 className="settings-list__title">Members</h3>
            </div>
            {state.members.map((member) => {
              const isSelf = member.userId === state.workspace.currentUserId;

              return (
                <article className="settings-row" key={member.membershipId}>
                  <div className="settings-row__main">
                    <div className="settings-row__copy">
                      <h4 className="card__title">{member.displayName ?? member.email}</h4>
                      <p className="table__copy">
                        {member.email}
                        {isSelf ? " · You" : ""}
                      </p>
                    </div>
                    <div className="settings-row__meta">
                      <span
                        className={`status-pill status-pill--${
                          member.role === "owner" ? "ready" : "draft"
                        }`}
                      >
                        {getWorkspaceRoleLabel(member.role)}
                      </span>
                      <p className="table__copy">
                        {getWorkspaceRoleDescription(member.role)}
                      </p>
                    </div>
                  </div>
                  {isOwner ? (
                    <div className="settings-row__actions">
                      <form action={updateWorkspaceMemberRole}>
                        <input name="membershipId" type="hidden" value={member.membershipId} />
                        <select className="field__input" defaultValue={member.role} name="role">
                          <option value="owner">Admin</option>
                          <option value="member">Member</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        <button className="button--ghost" type="submit">Save role</button>
                      </form>
                      {!isSelf ? (
                        <form action={removeWorkspaceMember}>
                          <input name="membershipId" type="hidden" value={member.membershipId} />
                          <button className="button--ghost" type="submit">
                            Remove
                          </button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          <div className="settings-list">
            <div className="settings-list__header">
              <h3 className="settings-list__title">Pending invites</h3>
            </div>
            {pendingInvitations.length === 0 ? (
              <p className="table__copy settings-list__empty">No pending invites.</p>
            ) : (
              pendingInvitations.map((invitation) => (
                <article className="settings-row" key={invitation.id}>
                  <div className="settings-row__main">
                    <div className="settings-row__copy">
                      <h4 className="card__title">{invitation.invitedEmail}</h4>
                      <p className="table__copy">
                        {getInvitationHistorySummary({
                          invitedByDisplayName: invitation.invitedByDisplayName,
                          invitedByEmail: invitation.invitedByEmail,
                          createdAt: invitation.createdAt,
                          now,
                        })}
                      </p>
                      <p className="table__copy">
                        {getInvitationStatusSummary({
                          status: invitation.status,
                          createdAt: invitation.createdAt,
                          expiresAt: invitation.expiresAt,
                          acceptedAt: invitation.acceptedAt,
                          revokedAt: invitation.revokedAt,
                        })}
                      </p>
                    </div>
                    <div className="settings-row__meta">
                      <span
                        className={`status-pill status-pill--${getInvitationStatusTone(invitation.status)}`}
                      >
                        {invitation.status}
                      </span>
                      <p className="table__copy">
                        {getWorkspaceRoleLabel(invitation.role)} · {getInvitationStatusDescription(invitation.status)}
                      </p>
                    </div>
                  </div>
                  {isOwner ? (
                    <div className="settings-row__actions">
                      <PendingInviteActions invitationId={invitation.id} />
                      <form action={revokeWorkspaceInvitation}>
                        <input name="invitationId" type="hidden" value={invitation.id} />
                        <button className="button--ghost" type="submit">
                          Revoke
                        </button>
                      </form>
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </div>

          <div className="settings-list">
            <div className="settings-list__header">
              <h3 className="settings-list__title">Invite history</h3>
            </div>
            {pastInvitations.length === 0 ? (
              <p className="table__copy settings-list__empty">No completed invites yet.</p>
            ) : (
              pastInvitations.map((invitation) => (
                <article className="settings-row" key={invitation.id}>
                  <div className="settings-row__main">
                    <div className="settings-row__copy">
                      <h4 className="card__title">{invitation.invitedEmail}</h4>
                      <p className="table__copy">
                        {getInvitationHistorySummary({
                          invitedByDisplayName: invitation.invitedByDisplayName,
                          invitedByEmail: invitation.invitedByEmail,
                          createdAt: invitation.createdAt,
                          now,
                        })}
                      </p>
                      <p className="table__copy">
                        {getInvitationStatusSummary({
                          status: invitation.status,
                          createdAt: invitation.createdAt,
                          expiresAt: invitation.expiresAt,
                          acceptedAt: invitation.acceptedAt,
                          revokedAt: invitation.revokedAt,
                        })}
                      </p>
                    </div>
                    <div className="settings-row__meta">
                      <span
                        className={`status-pill status-pill--${getInvitationStatusTone(invitation.status)}`}
                      >
                        {invitation.status}
                      </span>
                      <p className="table__copy">
                        {getWorkspaceRoleLabel(invitation.role)} · {getInvitationStatusDescription(invitation.status)}
                      </p>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Workspace Ownership</h2>
              <p className="settings-card__description">
                Transfer ownership to another teammate before stepping away.
              </p>
            </div>
          </div>
          {isOwner ? (
            ownershipCandidates.length > 0 ? (
              <form action={transferWorkspaceOwnership} className="settings-inline-form">
                <label className="field settings-inline-form__field">
                  <span className="field__label">New owner</span>
                  <select className="field__input" defaultValue="" name="membershipId" required>
                    <option disabled value="">
                      Select teammate
                    </option>
                    {ownershipCandidates.map((member) => (
                      <option key={member.membershipId} value={member.membershipId}>
                        {`${member.displayName ?? member.email} (${getWorkspaceRoleLabel(member.role)})`}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="button settings-inline-form__button" type="submit">
                  Transfer ownership
                </button>
              </form>
            ) : (
              <div className="settings-note-row">
                <p className="table__copy">
                  Add another teammate before you can transfer workspace ownership.
                </p>
              </div>
            )
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">Only workspace admins can transfer ownership.</p>
            </div>
          )}
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Workspace Access</h2>
              <p className="settings-card__description">
                Leave this workspace and switch to another one you already belong to.
              </p>
            </div>
          </div>
          <div className="settings-note-row">
            <p className="table__copy">
              {isOwner
                ? "Owners can leave after another owner remains on the workspace."
                : "You can leave this workspace at any time as long as you still have another workspace to switch into."}
            </p>
          </div>
          <form action={leaveWorkspace} className="settings-inline-form">
            <button className="button--ghost settings-inline-form__button" type="submit">
              Leave workspace
            </button>
          </form>
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Delete Workspace</h2>
              <p className="settings-card__description">
                Permanently remove this workspace and all of its content, connections, and history.
              </p>
            </div>
          </div>
          {isOwner ? (
            <>
              <div className="settings-note-row">
                <p className="table__copy">
                  Enter <strong>{state.workspace.name}</strong> exactly to confirm deletion. You also need another workspace to switch into after this one is removed.
                </p>
              </div>
              <form action={deleteWorkspace} className="settings-inline-form">
                <label className="field settings-inline-form__field">
                  <span className="field__label">Confirm workspace name</span>
                  <input
                    className="field__input"
                    name="confirmationName"
                    placeholder={state.workspace.name}
                    required
                    type="text"
                  />
                </label>
                <button className="button--ghost settings-inline-form__button" type="submit">
                  Delete workspace
                </button>
              </form>
            </>
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">Only workspace admins can delete this workspace.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
