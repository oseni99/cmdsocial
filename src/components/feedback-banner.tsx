import type { ReactNode } from "react";

type FeedbackBannerTone = "success" | "error" | "info";

type FeedbackBannerProps = {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  tone?: FeedbackBannerTone;
};

export function FeedbackBanner({ title, children, actions, tone = "info" }: FeedbackBannerProps) {
  const liveRole = tone === "error" ? "alert" : "status";
  const liveSetting = tone === "error" ? "assertive" : "polite";

  return (
    <section
      aria-live={liveSetting}
      className={`panel feedback-banner feedback-banner--${tone}`}
      role={liveRole}
    >
      <p className="feedback-banner__title">{title}</p>
      <p className="feedback-banner__copy">{children}</p>
      {actions}
    </section>
  );
}
