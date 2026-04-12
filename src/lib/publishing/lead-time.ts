const MINIMUM_SCHEDULING_LEAD_MS = 60 * 1000;
const LATE_PUBLISH_GRACE_MS = 10 * 60 * 1000;

export type PublicationSlaDecision =
  | {
      action: "wait";
    }
  | {
      action: "publish_now";
      isLate: boolean;
      lateByMs: number;
    }
  | {
      action: "fail_stale";
      staleByMs: number;
    };

export function getInitialPublicationAttemptAt(params: {
  scheduledFor: Date;
  mediaKinds: Array<"image" | "video">;
}) {
  void params;
  return null;
}

export function getMinimumSchedulingLeadMs() {
  return MINIMUM_SCHEDULING_LEAD_MS;
}

export function isScheduledTimeTooClose(params: {
  scheduledFor: Date;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  return params.scheduledFor.getTime() - now.getTime() < MINIMUM_SCHEDULING_LEAD_MS;
}

export function getPublicationSlaDecision(params: {
  scheduledFor: Date;
  now?: Date;
}) : PublicationSlaDecision {
  const now = params.now ?? new Date();
  const deltaMs = now.getTime() - params.scheduledFor.getTime();

  if (deltaMs < 0) {
    return {
      action: "wait",
    };
  }

  if (deltaMs <= LATE_PUBLISH_GRACE_MS) {
    return {
      action: "publish_now",
      isLate: deltaMs > 0,
      lateByMs: Math.max(deltaMs, 0),
    };
  }

  return {
    action: "fail_stale",
    staleByMs: deltaMs - LATE_PUBLISH_GRACE_MS,
  };
}
