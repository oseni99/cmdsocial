"use client";

import { useEffect } from "react";
import { toast } from "sonner";

type RouteFeedbackToastTone = "success" | "error" | "info";

type RouteFeedbackToastProps = {
  message?: string | null;
  nonce?: string | null;
  scope: string;
  title: string;
  tone?: RouteFeedbackToastTone;
};

export function RouteFeedbackToast({
  message,
  nonce,
  scope,
  title,
  tone = "info",
}: RouteFeedbackToastProps) {
  useEffect(() => {
    if (!message) {
      return;
    }

    const id = `route-feedback:${scope}:${nonce ?? message}`;
    const options = { description: message, id };

    if (tone === "success") {
      toast.success(title, options);
      return;
    }

    if (tone === "error") {
      toast.error(title, options);
      return;
    }

    toast.info(title, options);
  }, [message, nonce, scope, title, tone]);

  return null;
}
