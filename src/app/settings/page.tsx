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
          <div>
            <p className="settings-page__eyebrow">Workspace</p>
            <h1 className="settings-page__title">Settings</h1>
            <p className="settings-page__subtitle">
              Manage your personal account and the active workspace from one place.
            </p>
          </div>
        </header>

        <RouteFeedbackToast
          message={message}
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

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <p className="settings-page__eyebrow">Account</p>
              <h2 className="settings-card__title">Personal Account</h2>
              <p className="settings-card__description">
                This identity follows you across every workspace you can access. Your email is fixed
                after signup and is the address CMD Social uses for magic links.
              </p>
            </div>
          </div>
          <form action={updateAccountDisplayName} className="settings-inline-form">
            <label className="field settings-inline-form__field">
              <span className="field__label">Display name</span>
              <input
                className="field__input"
                defaultValue={account.displayName ?? ""}
                maxLength={255}
                name="displayName"
                placeholder="Your name"
                type="text"
              />
            </label>
            <button className="button settings-inline-form__button" type="submit">
              Save account
            </button>
          </form>
          <div className="settings-list">
            <article className="settings-row">
              <div className="settings-row__main">
                <div className="settings-row__copy">
                  <h4 className="card__title">Email</h4>
                  <p className="table__copy">
                    {account.email}
                    <br />
                    This address cannot be changed in-app.
                  </p>
                </div>
              </div>
            </article>
            <article className="settings-row">
              <div className="settings-row__main">
                <div className="settings-row__copy">
                  <h4 className="card__title">Sessions</h4>
                  <p className="table__copy">
                    Sign-in sessions are managed by Clerk. Use the account menu to log out of this
                    browser.
                  </p>
                </div>
                <span className="status-pill status-pill--ready">Clerk managed</span>
              </div>
            </article>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <p className="settings-page__eyebrow">Workspace</p>
              <h2 className="settings-card__title">Workspace Identity</h2>
              <p className="settings-card__description">
                Set the visible workspace name and logo so switching stays immediate and safe.
              </p>
            </div>
          </div>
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
              <form action={renameWorkspace} className="settings-inline-form">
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
                  Save name
                </button>
              </form>
            </div>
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
              <h2 className="settings-card__title">Scheduling Timezone</h2>
              <p className="settings-card__description">
                Choose the workspace time used when teammates schedule posts.
              </p>
            </div>
          </div>
          {isOwner ? (
            <form action={updateWorkspaceTimezone} className="settings-inline-form">
              <label className="field settings-inline-form__field">
                <span className="field__label">Timezone</span>
                <select className="field__input" defaultValue={state.workspace.timezone} name="timezone">
                  {CURATED_WORKSPACE_TIMEZONE_OPTIONS.map((timezone) => (
                    <option key={timezone} value={timezone}>
                      {timezone}
                    </option>
                  ))}
                </select>
              </label>
              <button className="button settings-inline-form__button" type="submit">
                Save timezone
              </button>
            </form>
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">
                Posts are scheduled in {state.workspace.timezone}. Only workspace admins can change it.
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
            <div className="settings-note-row">
              <ReviewPolicySelect
                action={updateWorkspaceReviewPolicy}
                currentValue={state.workspace.requireReviewApproval ? "required" : "optional"}
              />
            </div>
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
                    <div className="settings-row__actions">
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
                              <button className="button--ghost" type="submit">
                                Remove
                              </button>
                            </form>
                          ) : null}
                        </>
                      ) : (
                        <span
                          className={`status-pill status-pill--${
                            member.role === "owner" ? "ready" : "draft"
                          }`}
                        >
                          {getWorkspaceRoleLabel(member.role)}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {pendingInvitations.length > 0 ? (
          <div className="settings-list">
            <div className="settings-list__header">
              <h3 className="settings-list__title">Pending invites</h3>
            </div>
              {pendingInvitations.map((invitation) => (
                <article className="settings-row" key={invitation.id}>
                  <div className="settings-row__main">
                    <div className="settings-row__copy">
                      <h4 className="card__title">{invitation.invitedEmail}</h4>
                      <p className="table__copy">
                        {getWorkspaceRoleLabel(invitation.role)} · Expires {formatDate(invitation.expiresAt)}
                      </p>
                    </div>
                    <div className="settings-row__actions">
                      {isOwner ? (
                        <>
                          <PendingInviteActions invitationId={invitation.id} />
                          <form action={revokeWorkspaceInvitation}>
                            <input name="invitationId" type="hidden" value={invitation.id} />
                            <button className="button--ghost" type="submit">
                              Revoke
                            </button>
                          </form>
                        </>
                      ) : (
                        <span className="status-pill status-pill--draft">Pending</span>
                      )}
                    </div>
                  </div>
                </article>
              ))}
          </div>
          ) : null}

          {isOwner && ownershipCandidates.length > 0 ? (
            <div className="settings-list">
              <div className="settings-list__header">
                <h3 className="settings-list__title">Transfer ownership</h3>
              </div>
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
                  Transfer
                </button>
              </form>
            </div>
          ) : null}
        </section>

        <section className="settings-card settings-card--danger">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Danger Zone</h2>
              <p className="settings-card__description">
                Irreversible actions for this workspace.
              </p>
            </div>
          </div>
          <div className="settings-danger-actions">
            <div className="settings-danger-action">
              <div className="settings-danger-action__copy">
                <h3 className="settings-danger-action__title">Leave workspace</h3>
                <p className="table__copy">
                  {isLastAdmin
                    ? "Add or promote another admin before leaving this workspace."
                    : "Switch to another workspace you belong to."}
                </p>
              </div>
              <form action={leaveWorkspace}>
                <button
                  className="button--ghost settings-danger-action__btn"
                  disabled={isLastAdmin}
                  type="submit"
                >
                  Leave
                </button>
              </form>
            </div>
            {isOwner ? (
              <div className="settings-danger-action">
                <div className="settings-danger-action__copy">
                  <h3 className="settings-danger-action__title">Delete workspace</h3>
                  <p className="table__copy">Permanently remove all content, connections, and history.</p>
                </div>
                <DeleteWorkspaceDialog
                  action={deleteWorkspace}
                  workspaceName={state.workspace.name}
                />
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
