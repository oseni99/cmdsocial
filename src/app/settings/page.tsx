import {
  createWorkspaceInvitation,
  deleteWorkspace,
  leaveWorkspace,
  removeWorkspaceMember,
  renameWorkspace,
  revokeWorkspaceInvitation,
  transferWorkspaceOwnership,
  updateWorkspaceMemberRole,
} from "../workspace/actions";
import { getWorkspaceMembersState } from "@/lib/workspaces/members";
import { getWorkspaceInvitationsState } from "@/lib/workspaces/invitations";
import {
  getWorkspaceRoleDescription,
  getWorkspaceRoleLabel,
  isStarterWorkspaceName,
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
  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const inviteLink = getSingleParam(resolvedSearchParams, "inviteLink");
  const isOwner = state.workspace.role === "owner";
  const isStarterName = isStarterWorkspaceName(state.workspace.name);
  const ownershipCandidates = state.members.filter(
    (member) => member.userId !== state.workspace.currentUserId,
  );

  return (
    <main>
      <div className="shell workspace-page settings-page">
        <header className="settings-page__header">
          <div>
            <h1 className="settings-page__title">Settings</h1>
            <p className="settings-page__subtitle">Manage your workspace and team access.</p>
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

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <h2 className="settings-card__title">Workspace Name</h2>
              <p className="settings-card__description">Your workspace&apos;s visible name.</p>
            </div>
          </div>
          {isOwner ? (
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
                Save
              </button>
            </form>
          ) : (
            <div className="settings-note-row">
              <p className="table__copy">
                {isStarterName
                  ? "Only workspace admins can replace the starter workspace name."
                  : "Only workspace admins can rename this workspace."}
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
            {invitations.length === 0 ? (
              <p className="table__copy settings-list__empty">No pending invites.</p>
            ) : (
              invitations.map((invitation) => (
                <article className="settings-row" key={invitation.id}>
                  <div className="settings-row__main">
                    <div className="settings-row__copy">
                      <h4 className="card__title">{invitation.invitedEmail}</h4>
                      <p className="table__copy">
                        Expires {formatDate(invitation.expiresAt)}
                      </p>
                    </div>
                    <div className="settings-row__meta">
                      <span
                        className={`status-pill status-pill--${
                          invitation.status === "pending" ? "draft" : "ready"
                        }`}
                      >
                        {getWorkspaceRoleLabel(invitation.role)}
                      </span>
                      <p className="table__copy">{invitation.status}</p>
                    </div>
                  </div>
                  {isOwner && invitation.status === "pending" ? (
                    <div className="settings-row__actions">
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
