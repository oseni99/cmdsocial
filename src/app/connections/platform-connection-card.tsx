"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ReactNode } from "react";

import { removeConnectedAccount } from "./actions";
import type { PlatformConnectionCard } from "@/lib/connections/service";

type RemovePreview = {
  counts: {
    scheduled: number;
    publishing: number;
    reconnectNeeded: number;
    published: number;
    failed: number;
    canceled: number;
    preferredSelections: number;
  };
  hasBlockingWork: boolean;
} | null;

type PlatformConnectionCardProps = {
  card: PlatformConnectionCard;
  canManageConnections: boolean;
  connectHref: string;
  icon: ReactNode;
  activeForm: string | undefined;
  focusAccountId: number;
  removePreview: RemovePreview;
};

function getAccountInitials(label: string) {
  const parts = label
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 2);

  if (parts.length === 0) {
    return "AC";
  }

  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function getAccountPreviewMeta(params: {
  platformHandle: string | null;
  platformDisplayName: string | null;
  platformAccountId: string;
}) {
  return params.platformHandle ?? params.platformDisplayName ?? params.platformAccountId;
}

export function PlatformConnectionCardView({
  card,
  canManageConnections,
  connectHref,
  icon,
  activeForm,
  focusAccountId,
  removePreview,
}: PlatformConnectionCardProps) {
  const canToggle = card.accounts.length > 0;
  const hasFocusedRemove = activeForm === "remove" && card.accounts.some((account) => account.id === focusAccountId);
  const [isExpanded, setIsExpanded] = useState(hasFocusedRemove);

  useEffect(() => {
    if (hasFocusedRemove) {
      setIsExpanded(true);
    }
  }, [hasFocusedRemove]);

  return (
    <article className="card platform-card platform-card--connection">
      <div className="platform-card__header platform-card__header--connection">
        <div className="platform-card__identity">
          <span className={`platform-card__logo platform-card__logo--${card.platform}`} aria-hidden="true">
            {icon}
          </span>
          <div className="platform-card__identity-copy">
            <h3 className="card__title platform-card__title">{card.label}</h3>
          </div>
        </div>
        <div className="platform-card__header-actions">
          {card.accounts.length > 0 ? (
            <span className="platform-card__state platform-card__state--connected">Connected</span>
          ) : null}
          {card.actionDisabled ? (
            <span
              aria-disabled="true"
              className={`button--disabled platform-card__button${
                card.accounts.length === 0 ? " platform-card__button--secondary" : ""
              }`}
            >
              Connect
            </span>
          ) : canManageConnections ? (
            <Link
              className={`platform-card__button${
                card.accounts.length === 0 ? " platform-card__button--secondary" : " button"
              }`}
              href={connectHref}
              onClick={(event) => {
                event.stopPropagation();
              }}
            >
              Connect
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className={`button--disabled platform-card__button${
                card.accounts.length === 0 ? " platform-card__button--secondary" : ""
              }`}
            >
              Connect
            </span>
          )}
          {canToggle ? (
            <button
              type="button"
              className={`platform-card__icon-button platform-card__accordion-button${
                isExpanded ? " platform-card__accordion-button--expanded" : ""
              }`}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? "Hide" : "Show"} connected ${card.label} accounts`}
              onClick={() => {
                setIsExpanded((current) => !current);
              }}
            >
              <svg fill="none" height="16" viewBox="0 0 16 16" width="16">
                <path
                  d="M4 6L8 10L12 6"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.5"
                />
              </svg>
            </button>
          ) : (
            <span
              aria-hidden="true"
              className="platform-card__icon-button platform-card__accordion-placeholder"
            />
          )}
        </div>
      </div>
      {canToggle && isExpanded ? (
        <div className="platform-card__accounts-preview">
          {card.accounts.map((account) => (
            <div
              className={`platform-card__account-row${
                activeForm === "remove" && focusAccountId === account.id
                  ? " platform-card__account-row--expanded"
                  : ""
              }`}
              key={account.id}
            >
              <div className="platform-card__account-row-top">
                <div className="platform-card__account-main">
                  <span className="platform-card__account-avatar" aria-hidden="true">
                    {getAccountInitials(account.accountLabel)}
                  </span>
                  <div className="platform-card__account-copy">
                    <p className="platform-card__account-name">{account.accountLabel}</p>
                    <p className="platform-card__account-meta">
                      {getAccountPreviewMeta({
                        platformHandle: account.platformHandle,
                        platformDisplayName: account.platformDisplayName,
                        platformAccountId: account.platformAccountId,
                      })}
                    </p>
                  </div>
                </div>
                <div className="platform-card__account-controls">
                  <span className="platform-card__account-badge">LIVE</span>
                  {canManageConnections ? (
                    <Link
                      className="platform-card__account-action"
                      href={`/connections?form=remove&focusAccountId=${account.id}`}
                    >
                      Remove
                    </Link>
                  ) : null}
                </div>
              </div>
              {activeForm === "remove" && focusAccountId === account.id && removePreview ? (
                <div className="platform-card__account-warning">
                  <p className="platform-card__account-warning-title">
                    Remove {account.accountLabel} from future use?
                  </p>
                  <p className="platform-card__account-warning-copy">
                    This disconnects the account for future scheduling and clears any saved account selections tied to it. Published history stays intact.
                  </p>
                  <p className="platform-card__account-warning-copy">
                    {removePreview.hasBlockingWork
                      ? `This account still has ${removePreview.counts.scheduled} scheduled, ${removePreview.counts.publishing} publishing, and ${removePreview.counts.reconnectNeeded} reconnect-needed posts. Clear that work before removing it.`
                      : `This account has ${removePreview.counts.published} published, ${removePreview.counts.failed} failed, and ${removePreview.counts.canceled} canceled publication records on file, plus ${removePreview.counts.preferredSelections} saved channel selections that will be cleared.`}
                  </p>
                  <div className="platform-card__account-warning-actions">
                    {removePreview.hasBlockingWork ? (
                      <Link className="button--ghost" href="/publishing">
                        Review publishing queue
                      </Link>
                    ) : (
                      <form action={removeConnectedAccount}>
                        <input name="accountId" type="hidden" value={String(account.id)} />
                        <button className="button--ghost" type="submit">
                          Confirm remove
                        </button>
                      </form>
                    )}
                    <Link className="platform-card__account-cancel" href="/connections">
                      Cancel
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}
