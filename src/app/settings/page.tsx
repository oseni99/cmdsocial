import { PendingInviteActions } from "./copy-invite-button";
import { DeleteWorkspaceDialog } from "./delete-workspace-dialog";
import { LogoUpload } from "./logo-upload";
import { MemberRoleSelect } from "./member-role-select";
import { ReviewPolicySelect } from "./review-policy-select";
import { updateAccountDisplayName } from "@/app/auth/actions";
import { FeedbackBanner } from "@/components/feedback-banner";
import { RouteFeedbackToast } from "@/components/route-feedback-toast";
import {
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
  updateWorkspaceTimezone,
} from "../workspace/actions";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getWorkspaceMembersState } from "@/lib/workspaces/members";
import { getWorkspaceInvitationsState } from "@/lib/workspaces/invitations";
import {
  getWorkspaceInitials,
  getWorkspaceRoleLabel,
  isStarterWorkspaceName,
  CURATED_WORKSPACE_TIMEZONE_OPTIONS,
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

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const state = await getWorkspaceMembersState();
  const invitations = await getWorkspaceInvitationsState();
  const db = getDb();
  const accountRows = await db
    .select({
      email: users.email,
      displayName: users.displayName,
    })
    .from(users)
    .where(eq(users.id, state.workspace.currentUserId))
    .limit(1);
  const account = accountRows[0] ?? {
    email: "",
    displayName: null,
  };
  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const nonce = getSingleParam(resolvedSearchParams, "t");
  const inviteLink = getSingleParam(resolvedSearchParams, "inviteLink");
  const isOwner = state.workspace.role === "owner";
  const isReadOnlySettings = !isOwner;
  const isStarterName = isStarterWorkspaceName(state.workspace.name);
  const pendingInvitations = invitations.filter((invitation) => invitation.status === "pending");
  const ownershipCandidates = state.members.filter(
    (member) => member.userId !== state.workspace.currentUserId,
  );
  const isLastAdmin = isOwner && state.ownerCount <= 1;

  return (
    <main>
      <div className="shell workspace-page settings-page">
        <header className="settings-page__header">
          <h1 className="settings-page__title">Settings</h1>
          <p className="settings-page__subtitle">
            Manage your personal account and workspace from one place.
          </p>
        </header>

        <RouteFeedbackToast
          message={message}
          nonce={nonce}
          scope="settings"
          title={feedback === "error" ? "Something needs attention" : "Settings updated"}
          tone={feedback === "error" ? "error" : "success"}
        />

        {isReadOnlySettings ? (
          <FeedbackBanner title="Admin access">
            You can review workspace identity, members, and invite history here, but only workspace
            admins can update settings, manage teammates, or change connected-account access.
          </FeedbackBanner>
        ) : null}

        {/* ── Account ── */}
        <section className="settings-section">
          <div className="settings-section__header">
            <h2 className="settings-section__title">Account</h2>
          </div>

          <div className="settings-field-group">
            <form action={updateAccountDisplayName} className="settings-field-row">
              <label className="settings-field">
                <span className="settings-field__label">Display name</span>
                <input
                  className="settings-field__input"
                  defaultValue={account.displayName ?? ""}
                  maxLength={255}
                  name="displayName"
                  placeholder="Your name"
                  type="text"
                />
              </label>
              <button className="settings-action-btn" type="submit">Save</button>
            </form>
          </div>

          <div className="settings-field-group">
            <div className="settings-field-row settings-field-row--static">
              <div className="settings-field">
                <span className="settings-field__label">Email</span>
                <span className="settings-field__value">{account.email}</span>
              </div>
            </div>
          </div>
        </section>

        {/* ── Workspace ── */}
        <section className="settings-section">
          <div className="settings-section__header">
            <h2 className="settings-section__title">Workspace</h2>
          </div>

          <div className="settings-field-group">
            {isOwner ? (
              <div className="settings-identity-row">
                <LogoUpload
                  currentLogoUrl={
                    state.workspace.logoMediaAssetId
                      ? `/api/media/${state.workspace.logoMediaAssetId}`
                      : null
                  }
                  initials={getWorkspaceInitials(state.workspace.name)}
                  uploadAction={updateWorkspaceLogo}
                />
                <form action={renameWorkspace} className="settings-field-row">
                  <label className="settings-field">
                    <span className="settings-field__label">Name</span>
                    <input
                      className="settings-field__input"
                      defaultValue={state.workspace.name}
                      maxLength={WORKSPACE_NAME_MAX_LENGTH}
                      name="name"
                      placeholder="Acme Studio"
                      required
                      type="text"
                    />
                  </label>
                  <button className="settings-action-btn" type="submit">Save</button>
                </form>
              </div>
            ) : (
              <p className="settings-hint">
                {isStarterName
                  ? "Only workspace admins can replace the starter workspace name and adjust identity."
                  : "Only workspace admins can update this workspace identity."}
              </p>
            )}
          </div>

          <div className="settings-field-group">
            {isOwner ? (
              <form action={updateWorkspaceTimezone} className="settings-field-row">
                <label className="settings-field">
                  <span className="settings-field__label">Timezone</span>
                  <select className="settings-field__input" defaultValue={state.workspace.timezone} name="timezone">
                    {CURATED_WORKSPACE_TIMEZONE_OPTIONS.map((timezone) => (
                      <option key={timezone} value={timezone}>
                        {timezone}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="settings-action-btn" type="submit">Save</button>
              </form>
            ) : (
              <div className="settings-field-row settings-field-row--static">
                <div className="settings-field">
                  <span className="settings-field__label">Timezone</span>
                  <span className="settings-field__value">{state.workspace.timezone}</span>
                </div>
              </div>
            )}
          </div>

          <div className="settings-field-group">
            {isOwner ? (
              <ReviewPolicySelect
                action={updateWorkspaceReviewPolicy}
                currentValue={state.workspace.requireReviewApproval ? "required" : "optional"}
              />
            ) : (
              <div className="settings-field-row settings-field-row--static">
                <div className="settings-field">
                  <span className="settings-field__label">Review workflow</span>
                  <span className="settings-field__value">
                    {state.workspace.requireReviewApproval ? "Approval required" : "Approval optional"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── Team ── */}
        <section className="settings-section">
          <div className="settings-section__header">
            <h2 className="settings-section__title">Team</h2>
          </div>

          {isOwner ? (
            <form action={createWorkspaceInvitation} className="settings-invite-row">
              <label className="settings-field settings-invite-row__email">
                <span className="settings-field__label">Email</span>
                <input className="settings-field__input" name="email" required type="email" />
              </label>
              <label className="settings-field settings-invite-row__role">
                <span className="settings-field__label">Role</span>
                <select className="settings-field__input" defaultValue="member" name="role">
                  <option value="owner">Admin</option>
                  <option value="member">Member</option>
                  <option value="viewer">Viewer</option>
                </select>
              </label>
              <button className="settings-action-btn" type="submit">Invite</button>
            </form>
          ) : (
            <p className="settings-hint">Only workspace admins can invite teammates.</p>
          )}

          {inviteLink ? (
            <p className="settings-hint">
              Invite link: <code className="settings-inline-code">{inviteLink}</code>
            </p>
          ) : null}

          <div className="settings-member-list">
            {state.members.map((member) => {
              const isSelf = member.userId === state.workspace.currentUserId;

              return (
                <article className="settings-member" key={member.membershipId}>
                  <div className="settings-member__info">
                    <span className="settings-member__name">{member.displayName ?? member.email}</span>
                    <span className="settings-member__meta">
                      {member.email}
                      {isSelf ? " · You" : ""}
                    </span>
                  </div>
                  <div className="settings-member__actions">
                    {isOwner ? (
                      <>
                        <MemberRoleSelect
                          action={updateWorkspaceMemberRole}
                          currentRole={member.role}
                          membershipId={member.membershipId}
                        />
                        {!isSelf ? (
                          <form action={removeWorkspaceMember}>
                            <input name="membershipId" type="hidden" value={member.membershipId} />
                            <button className="settings-text-btn" type="submit">Remove</button>
                          </form>
                        ) : null}
                      </>
                    ) : (
                      <span className="settings-role-badge">{getWorkspaceRoleLabel(member.role)}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {pendingInvitations.length > 0 ? (
            <div className="settings-member-list">
              <p className="settings-member-list__label">Pending invites</p>
              {pendingInvitations.map((invitation) => (
                <article className="settings-member" key={invitation.id}>
                  <div className="settings-member__info">
                    <span className="settings-member__name">{invitation.invitedEmail}</span>
                    <span className="settings-member__meta">
                      {getWorkspaceRoleLabel(invitation.role)} · Expires {formatDate(invitation.expiresAt)}
                    </span>
                  </div>
                  <div className="settings-member__actions">
                    {isOwner ? (
                      <>
                        <PendingInviteActions invitationId={invitation.id} />
                        <form action={revokeWorkspaceInvitation}>
                          <input name="invitationId" type="hidden" value={invitation.id} />
                          <button className="settings-text-btn" type="submit">Revoke</button>
                        </form>
                      </>
                    ) : (
                      <span className="settings-role-badge">Pending</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : null}

          {isOwner && ownershipCandidates.length > 0 ? (
            <div className="settings-field-group">
              <form action={transferWorkspaceOwnership} className="settings-field-row">
                <label className="settings-field">
                  <span className="settings-field__label">Transfer ownership</span>
                  <select className="settings-field__input" defaultValue="" name="membershipId" required>
                    <option disabled value="">Select teammate</option>
                    {ownershipCandidates.map((member) => (
                      <option key={member.membershipId} value={member.membershipId}>
                        {`${member.displayName ?? member.email} (${getWorkspaceRoleLabel(member.role)})`}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="settings-action-btn" type="submit">Transfer</button>
              </form>
            </div>
          ) : null}
        </section>

        {/* ── Danger ── */}
        <section className="settings-section settings-section--danger">
          <div className="settings-section__header">
            <h2 className="settings-section__title">Danger zone</h2>
          </div>

          <div className="settings-danger-row">
            <div className="settings-danger-row__copy">
              <h3 className="settings-danger-row__title">Leave workspace</h3>
              <p className="settings-danger-row__desc">
                {isLastAdmin
                  ? "Add or promote another admin before leaving this workspace."
                  : "Switch to another workspace you belong to."}
              </p>
            </div>
            <form action={leaveWorkspace}>
              <button className="settings-text-btn settings-text-btn--danger" disabled={isLastAdmin} type="submit">
                Leave
              </button>
            </form>
          </div>

          {isOwner ? (
            <div className="settings-danger-row">
              <div className="settings-danger-row__copy">
                <h3 className="settings-danger-row__title">Delete workspace</h3>
                <p className="settings-danger-row__desc">Permanently remove all content, connections, and history.</p>
              </div>
              <DeleteWorkspaceDialog
                action={deleteWorkspace}
                workspaceName={state.workspace.name}
              />
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}
