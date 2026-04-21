import Link from "next/link";

import {
  addWorkspaceMember,
  createWorkspaceInvitation,
  removeWorkspaceMember,
  renameWorkspace,
  revokeWorkspaceInvitation,
  updateWorkspaceMemberRole,
} from "./actions";
import { getMailDeliveryMode } from "@/lib/email/mailer";
import { getWorkspaceMembersState } from "@/lib/workspaces/members";
import { getWorkspaceInvitationsState } from "@/lib/workspaces/invitations";
import { isStarterWorkspaceName } from "@/lib/workspaces/settings";

export const dynamic = "force-dynamic";

type WorkspacePageProps = {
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

export default async function WorkspacePage({ searchParams }: WorkspacePageProps) {
  const state = await getWorkspaceMembersState();
  const invitations = await getWorkspaceInvitationsState();
  const resolvedSearchParams = (await searchParams) ?? {};
  const feedback = getSingleParam(resolvedSearchParams, "feedback");
  const message = getSingleParam(resolvedSearchParams, "message");
  const inviteLink = getSingleParam(resolvedSearchParams, "inviteLink");
  const isOwner = state.workspace.role === "owner";
  const mailDeliveryMode = getMailDeliveryMode();
  const isStarterName = isStarterWorkspaceName(state.workspace.name);

  return (
    <main>
      <div className="shell workspace-page">
        <section className="hero">
          <div className="hero__content">
            <div className="hero__copy-wrap">
              <p className="hero__eyebrow">Workspace</p>
              <h1 className="hero__title">Manage the people inside this workspace.</h1>
              <p className="hero__copy">
                This is the first collaboration slice: owners can add existing users directly,
                create invite links for future teammates, promote another owner, or remove members
                when access should end.
              </p>
            </div>
            <div className="stats">
              <article className="stat">
                <p className="stat__title">Workspace</p>
                <p className="stat__value">{state.workspace.name}</p>
                <p className="stat__copy">
                  Primary owner: {state.workspace.ownerName ?? state.workspace.ownerEmail}
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Members</p>
                <p className="stat__value">{state.members.length}</p>
                <p className="stat__copy">
                  Owners {state.ownerCount} · Members {state.members.length - state.ownerCount}
                </p>
              </article>
              <article className="stat">
                <p className="stat__title">Your role</p>
                <p className="stat__value">{state.workspace.role}</p>
                <p className="stat__copy">
                  {isOwner
                    ? "You can add, promote, or remove workspace members."
                    : "You can view the current team, but only owners can change access."}
                </p>
              </article>
            </div>
          </div>
          <nav className="nav" aria-label="Workspace navigation">
            <Link className="nav__link" href="/">
              Overview
            </Link>
            <Link className="nav__link" href="/content">
              Content
            </Link>
            <Link className="nav__link" href="/publishing">
              Publishing
            </Link>
            <Link className="nav__link" href="/connections">
              Connections
            </Link>
            <Link className="nav__link" href="/workspace">
              Workspace
            </Link>
          </nav>
        </section>

        {message ? (
          <section
            className={`panel feedback-banner ${
              feedback === "error" ? "feedback-banner--error" : "feedback-banner--success"
            }`}
          >
            <p className="feedback-banner__title">
              {feedback === "error" ? "Something needs attention" : "Workspace updated"}
            </p>
            <p className="feedback-banner__copy">{message}</p>
          </section>
        ) : null}

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">Workspace settings</p>
              <h2 className="section__title form-card__title">
                {isStarterName ? "Give this workspace a real name" : "Keep the workspace name clear"}
              </h2>
            </div>
            <p className="card__copy">
              {isStarterName
                ? "New accounts start on the shared starter name `default-cmd`. Rename it to the brand, client, or team this workspace actually represents."
                : "A clear workspace name makes switching between brands or teams much less confusing once you belong to more than one."}
            </p>
            {isStarterName ? (
              <div className="empty-state">
                <p className="table__copy">
                  Good examples: <strong>Acme Studio</strong>, <strong>Oluwatosin Brand</strong>, or <strong>Northwind Client</strong>.
                </p>
              </div>
            ) : null}
            {isOwner ? (
              <form action={renameWorkspace} className="form-stack">
                <label className="field">
                  <span className="field__label">Workspace name</span>
                  <input
                    className="field__input"
                    defaultValue={state.workspace.name}
                    maxLength={255}
                    name="name"
                    placeholder="Acme Studio"
                    required
                    type="text"
                  />
                </label>
                <button className="button" type="submit">
                  {isStarterName ? "Name this workspace" : "Save workspace name"}
                </button>
              </form>
            ) : (
              <div className="empty-state">
                <p className="table__copy">
                  {isStarterName
                    ? "Only workspace owners can replace the starter workspace name."
                    : "Only workspace owners can rename this workspace."}
                </p>
              </div>
            )}
          </article>

          <article className="card form-card">
            <div>
              <p className="section__eyebrow">Add member</p>
              <h2 className="section__title form-card__title">Bring an existing user into this workspace</h2>
            </div>
            <p className="card__copy">
              This is the fastest path when the teammate already has a CMD Social account. If they do
              not, use the invite-link flow below so they can sign up first and still land in the
              right workspace.
            </p>
            {isOwner ? (
              <form action={addWorkspaceMember} className="form-stack">
                <label className="field">
                  <span className="field__label">Email</span>
                  <input className="field__input" name="email" type="email" required />
                </label>
                <label className="field">
                  <span className="field__label">Role</span>
                  <select className="field__input" name="role" defaultValue="member">
                    <option value="member">Member</option>
                    <option value="owner">Owner</option>
                  </select>
                </label>
                <button className="button" type="submit">
                  Add member
                </button>
              </form>
            ) : (
              <div className="empty-state">
                <p className="table__copy">
                  Only workspace owners can add people here.
                </p>
              </div>
            )}
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Current team</p>
              <h2 className="section__title form-card__title">Everyone who can access this workspace</h2>
            </div>
            <div className="list-stack">
              {state.members.map((member) => {
                const isSelf = member.userId === state.workspace.currentUserId;

                return (
                  <article className="record-card" key={member.membershipId}>
                    <div className="record-card__top">
                      <div>
                        <h3 className="card__title">{member.displayName ?? member.email}</h3>
                        <p className="table__copy">
                          {member.email} · Added {formatDate(member.createdAt)}
                          {isSelf ? " · You" : ""}
                        </p>
                      </div>
                      <span className={`status-pill status-pill--${member.role === "owner" ? "ready" : "draft"}`}>
                        {member.role}
                      </span>
                    </div>
                    {isOwner ? (
                      <div className="action-row">
                        <form action={updateWorkspaceMemberRole}>
                          <input name="membershipId" type="hidden" value={member.membershipId} />
                          <input
                            name="role"
                            type="hidden"
                            value={member.role === "owner" ? "member" : "owner"}
                          />
                          <button className="button--ghost" type="submit">
                            Make {member.role === "owner" ? "member" : "owner"}
                          </button>
                        </form>
                        <form action={removeWorkspaceMember}>
                          <input name="membershipId" type="hidden" value={member.membershipId} />
                          <button className="button--ghost" type="submit">
                            Remove
                          </button>
                        </form>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </article>
        </section>

        <section className="panel section split-layout">
          <article className="card form-card">
            <div>
              <p className="section__eyebrow">Invite by link</p>
              <h2 className="section__title form-card__title">Create and send a pending invitation</h2>
            </div>
            <p className="card__copy">
              This invitation can be created before the teammate signs up. They will still need to create or use an account with the same email before they can accept it.
            </p>
            <p className="card__copy">
              {mailDeliveryMode === "smtp"
                ? "Email delivery is configured, so CMD Social will send the invite automatically and still show the link here as a backup."
                : "Email delivery is not configured in this environment yet, so CMD Social will create the invite and show you the link to share manually."}
            </p>
            {isOwner ? (
              <>
                <form action={createWorkspaceInvitation} className="form-stack">
                  <label className="field">
                    <span className="field__label">Invited email</span>
                    <input className="field__input" name="email" type="email" required />
                  </label>
                  <label className="field">
                    <span className="field__label">Role</span>
                    <select className="field__input" name="role" defaultValue="member">
                      <option value="member">Member</option>
                      <option value="owner">Owner</option>
                    </select>
                  </label>
                  <button className="button" type="submit">
                    Create invite link
                  </button>
                </form>
                {inviteLink ? (
                  <div className="empty-state" style={{ marginTop: "1rem" }}>
                    <p className="table__copy">
                      {mailDeliveryMode === "smtp"
                        ? "Backup invite link:"
                        : "Share this invite path with your teammate:"}
                    </p>
                    <code>{inviteLink}</code>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="empty-state">
                <p className="table__copy">Only workspace owners can create invitations.</p>
              </div>
            )}
          </article>

          <article className="panel section">
            <div>
              <p className="section__eyebrow">Pending invites</p>
              <h2 className="section__title form-card__title">Invitation history for this workspace</h2>
            </div>
            {invitations.length === 0 ? (
              <div className="empty-state">
                <p className="table__copy">No invitations yet.</p>
              </div>
            ) : (
              <div className="list-stack">
                {invitations.map((invitation) => (
                  <article className="record-card" key={invitation.id}>
                    <div className="record-card__top">
                      <div>
                        <h3 className="card__title">{invitation.invitedEmail}</h3>
                        <p className="table__copy">
                          {invitation.role} · Expires {formatDate(invitation.expiresAt)}
                        </p>
                      </div>
                      <span className={`status-pill status-pill--${invitation.status === "pending" ? "draft" : "ready"}`}>
                        {invitation.status}
                      </span>
                    </div>
                    {isOwner && invitation.status === "pending" ? (
                      <div className="action-row">
                        <form action={revokeWorkspaceInvitation}>
                          <input name="invitationId" type="hidden" value={invitation.id} />
                          <button className="button--ghost" type="submit">
                            Revoke
                          </button>
                        </form>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </article>
        </section>
      </div>
    </main>
  );
}
